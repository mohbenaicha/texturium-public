import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import { runNormalGenerate } from '../../src/app/generate/runNormalGenerate';
import { toPictureTargets } from '../../src/app/generate/findSourceAlbedo';
import { KNOWN_MODELS } from '../../src/generation';
import { decodePixelPicture, encodePixelPicture } from '../../src/app/generate/normalPictureCodec';
import { createBrowserNormalWork } from '../../src/generation/normal/runNormalWork';
import { ensureUvs, loadModel, readUvMesh, validateReturned } from '../../src/projection/engine';
import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import { resolved } from '../keys/fakeResolveKey';
import { minimalAlbedoSet } from './masksProjectLiveHarness';

const MODEL_FILE = 'kroot_elder_1model.glb';
const SIZE = 1024;

export interface NormalLiveResult {
  ok: boolean;
  errorMessage?: string;
  returnedBase64: string;
  returnedMime: string;
  returnedSize: { width: number; height: number };
  applied: boolean;
  edgeComparison?: { correlation: number; shiftedBest: { dx: number; dy: number; correlation: number }; meanRgb: [number, number, number]; flatShare: number };
  millis: number;
}

const toBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
};
const fromBase64 = (text: string): Blob => new Blob([Uint8Array.from(atob(text), (character) => character.charCodeAt(0))], { type: 'image/png' });
const okVoid = { ok: true as const, value: undefined };

async function readGrey(blob: Blob, side: number): Promise<{ grey: Float32Array; rgb: Uint8ClampedArray }> {
  const bitmap = await createImageBitmap(blob, { resizeWidth: side, resizeHeight: side, resizeQuality: 'high' });
  const canvas = new OffscreenCanvas(side, side);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  const rgb = context.getImageData(0, 0, side, side).data;
  const grey = new Float32Array(side * side);
  for (let index = 0; index < grey.length; index++) grey[index] = (rgb[index * 4]! * 0.299 + rgb[index * 4 + 1]! * 0.587 + rgb[index * 4 + 2]! * 0.114) / 255;
  return { grey, rgb };
}

function edgeMagnitude(grey: Float32Array, side: number): Float32Array {
  const out = new Float32Array(side * side);
  for (let y = 1; y < side - 1; y++) {
    for (let x = 1; x < side - 1; x++) {
      const at = (dx: number, dy: number): number => grey[(y + dy) * side + x + dx]!;
      const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
      const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
      out[y * side + x] = Math.hypot(gx, gy);
    }
  }
  return out;
}

function correlate(first: Float32Array, second: Float32Array, side: number, dx: number, dy: number): number {
  let sumA = 0, sumB = 0, count = 0;
  const margin = 16;
  for (let y = margin; y < side - margin; y++) for (let x = margin; x < side - margin; x++) { sumA += first[y * side + x]!; sumB += second[(y + dy) * side + x + dx]!; count++; }
  const meanA = sumA / count, meanB = sumB / count;
  let covariance = 0, varianceA = 0, varianceB = 0;
  for (let y = margin; y < side - margin; y++) {
    for (let x = margin; x < side - margin; x++) {
      const a = first[y * side + x]! - meanA, b = second[(y + dy) * side + x + dx]! - meanB;
      covariance += a * b; varianceA += a * a; varianceB += b * b;
    }
  }
  return covariance / (Math.sqrt(varianceA * varianceB) || 1);
}

// normal-map N8: one real normal-map run (sunburst, 1K, low) from the source albedo through the app's own run function, project store and adapters. Informational: the edges of the
// returned map are compared with the albedo's (correlation at zero shift and the best shift within +-8 px at 256 px), the mean colour (a tangent-space map sits near 128,128,255) and
// the share of near-flat pixels. The key is handed in by the test from the environment and held only by this page.
export async function runLiveNormal(args: { apiKey: string; albedoBase64: string; quality: string; detail: 1 | 2 | 3 | 4; provider: 'openai' | 'gemini'; modelId: string }): Promise<NormalLiveResult> {
  const started = performance.now();
  const empty: NormalLiveResult = { ok: false, returnedBase64: '', returnedMime: '', returnedSize: { width: 0, height: 0 }, applied: false, millis: 0 };
  try {
    const glb = await (await fetch(`/tests/fixtures/models/${MODEL_FILE}`)).arrayBuffer();
    const loaded = await loadModel(glb);
    if (!loaded.ok) return { ...empty, errorMessage: loaded.error.message };
    let model = loaded.value;
    if (model.meshRecord.uvSource === 'none') {
      const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
      if (!unwrapped.ok) return { ...empty, errorMessage: unwrapped.error.message };
      model = unwrapped.value;
    }
    const view = new DataView(glb);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, view.getUint32(12, true)))) as { materials?: Array<{ name?: string }> };
    const materials = toPictureTargets((json.materials ?? [{}]).map((entry, index) => ({ index, name: entry.name ?? `material ${index}` })));

    const opened = await openBrowserProjectStore(`live-normal-${Date.now()}`);
    if (!opened.ok) return { ...empty, errorMessage: opened.error.message };
    const store = opened.value;
    const created = await store.createProject({
      name: 'live normal', mesh: model.meshRecord, model: new Blob([glb]),
      generate: { prompt: '', referenceImages: [], channel: 'normal', normalDetail: args.detail, provider: args.provider, modelId: args.modelId, resolutionKey: '1K', atlasKey: '1K', atlasRender: 'grey', tileBorder: true, quality: args.quality, mode: 'standard', customPlan: null, customSetups: [] },
    });
    if (!created.ok) return { ...empty, errorMessage: created.error.message };
    const projectId = created.value.id;
    const albedoBlob = fromBase64(args.albedoBase64);
    if (!(await store.saveSet(projectId, minimalAlbedoSet('albedo-set'))).ok) return { ...empty, errorMessage: 'the source albedo set could not be stored' };
    const baked = await store.saveBake('albedo-set', albedoBlob, SIZE);
    if (!baked.ok) return { ...empty, errorMessage: baked.error.message };
    const applied = await store.applyPicture(projectId, baked.value.id, materials);
    if (!applied.ok) return { ...empty, errorMessage: applied.error.message };

    let returned: Blob | null = null;
    const backends = createBrowserBackends();
    const known = KNOWN_MODELS.find((entry) => entry.provider === args.provider && entry.id === args.modelId);
    const outcome = await runNormalGenerate(
      { projectId, detail: args.detail, provider: args.provider, modelId: args.modelId, resolutionKey: '1K', sizePx: SIZE, quality: args.quality, canvases: known?.canvases, materials },
      {
        store,
        keys: { ensureUnlocked: async () => okVoid, resolveKey: async () => resolved(args.apiKey) } as never,
        createImageGenerator: backends.createImageGenerator,
        engine: { validateReturned },
        pixels: { readMesh: () => readUvMesh(model), work: createBrowserNormalWork(), decodePicture: decodePixelPicture, encodePicture: encodePixelPicture },
        signal: AbortSignal.timeout(540_000),
        report: () => undefined,
        onSourceRead: () => undefined,
        onNormalMade: () => undefined,
        onImageReturned: (image) => { returned = image.blob; },
      },
    );
    const millis = Math.round(performance.now() - started);
    const returnedBlob = returned as Blob | null;
    const out: NormalLiveResult = { ...empty, millis };
    if (returnedBlob !== null) {
      out.returnedBase64 = await toBase64(returnedBlob);
      out.returnedMime = returnedBlob.type;
      const bitmap = await createImageBitmap(returnedBlob);
      out.returnedSize = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
    }
    if (!outcome.ok) return { ...out, errorMessage: outcome.error.message };
    out.ok = true;
    out.applied = outcome.value.applied;

    const side = 256;
    const source = await readGrey(albedoBlob, side);
    const map = await readGrey(returnedBlob!, side);
    const sourceEdges = edgeMagnitude(source.grey, side);
    const mapEdges = edgeMagnitude(map.grey, side);
    let best = { dx: 0, dy: 0, correlation: -2 };
    for (let dy = -8; dy <= 8; dy++) for (let dx = -8; dx <= 8; dx++) { const correlation = correlate(sourceEdges, mapEdges, side, dx, dy); if (correlation > best.correlation) best = { dx, dy, correlation }; }
    let red = 0, green = 0, blue = 0, flat = 0;
    const pixels = side * side;
    for (let index = 0; index < pixels; index++) {
      const r = map.rgb[index * 4]!, g = map.rgb[index * 4 + 1]!, b = map.rgb[index * 4 + 2]!;
      red += r; green += g; blue += b;
      if (Math.abs(r - 128) < 12 && Math.abs(g - 128) < 12 && b > 230) flat++;
    }
    out.edgeComparison = {
      correlation: Math.round(correlate(sourceEdges, mapEdges, side, 0, 0) * 1000) / 1000,
      shiftedBest: { dx: best.dx, dy: best.dy, correlation: Math.round(best.correlation * 1000) / 1000 },
      meanRgb: [Math.round(red / pixels), Math.round(green / pixels), Math.round(blue / pixels)],
      flatShare: Math.round((flat / pixels) * 1000) / 1000,
    };
    return out;
  } catch (error) {
    return { ...empty, errorMessage: String(error) };
  }
}

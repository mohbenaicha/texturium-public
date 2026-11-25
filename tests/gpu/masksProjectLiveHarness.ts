import { WebGLRenderer } from 'three';
import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import { bakeMasksFlow } from '../../src/app/masks/bakeMasksFlow';
import { createMasksController } from '../../src/app/masks/MasksController';
import { createMasksPorts } from '../../src/app/masks/createMasksPorts';
import { encodeGreyPng } from '../../src/app/masks/greyPng';
import { runMaskGenerate, type MaskRunDeps } from '../../src/app/generate/runMaskGenerate';
import { toPictureTargets } from '../../src/app/generate/findSourceAlbedo';
import { waitForPaint } from '../../src/app/waitForPaint';
import { loadBaseMaterials } from '../../src/materialMasks/table/loadBaseMaterials';
import { loadMaterialVectors } from '../../src/materialMasks/table/loadMaterialVectors';
import { classifyPixelsToPalette, NONE_LABEL } from '../../src/materialMasks';
import { captureAtlas, captureLabelledSheet, chooseCameras, createDefaultLayerValues, createSession, ensureUvs, loadModel, readUvMesh, validateReturned } from '../../src/projection/engine';
import { openBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import type { NewSetInput } from '../../src/projects/ProjectStore';
import { resolved } from '../keys/fakeResolveKey';

const MODEL_FILE = 'kroot_elder_1model.glb';
const IMAGE_MODEL = 'gpt-image-2.5-sunburst';
const DESCRIBE = { provider: 'openai', modelId: 'gpt-6-luna' } as const;
const SIZE = 1024;

export interface MasksProjectLiveResult {
  ok: boolean;
  errorMessage?: string;
  errorStep?: string;
  steps: string[];
  components: Array<{ name: string; description: string; location: string; hex: string }>;
  sheetBase64: string;
  atlasBase64: string;
  returnedBase64: string;
  returnedMime: string;
  returnedSize: { width: number; height: number };
  returnedLabelShare: Record<string, number>; // share of the returned image's pixels per palette label ('none' = no label)
  bake?: {
    sizePx: number;
    labelShare: Record<string, number>;
    usedLabels: number[];
    paletteLabels: number[];
    roughBase64: string;
    metalBase64: string;
    labelsBase64: string;
    record: unknown;
    pictures: Array<{ id: string; channel: string; sources: string }>;
    flow: string;
  };
  millis: number;
  /** mask-generation R24: a second run on the same project, after the first was baked; what the enhancer was told and answered, and what the second bake did to the rows. */
  rerun?: {
    error?: string;
    describeCalls: Array<{ prompt: string; reply: string }>;
    componentNames: string[];
    componentIds: string[]; // of the second set's plan
    rowNamesBefore: string[];
    rowIdsBefore: string[];
    rowNamesAfter: string[];
    rowIdsAfter: string[];
    reusedIds: string[]; // ids of the second plan that were already row ids
    millis: number;
  };
}

const toBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
};
const fromBase64 = (text: string): Blob => new Blob([Uint8Array.from(atob(text), (character) => character.charCodeAt(0))], { type: 'image/png' });
const okVoid = { ok: true as const, value: undefined };

export function minimalAlbedoSet(id: string): NewSetInput {
  const ids = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5'];
  const camera = (cameraId: string, layerIndex: number) => ({
    id: cameraId, role: 'core' as const, layerIndex, name: `View ${layerIndex}`, azimuthDeg: layerIndex * 90, elevationDeg: 0,
    frustum: { left: -1, right: 1, bottom: -1, top: 1, near: 0.1, far: 10 }, position: [0, 0, 5] as [number, number, number], target: [0, 0, 0] as [number, number, number],
    cropRect: { x: 0, y: 0, w: 0.4, h: 0.4 }, trimRect: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, imageIndex: 0,
  });
  return {
    id, kind: 'albedo', createdAt: new Date().toISOString(), prompt: 'source albedo', provider: 'openai', modelId: IMAGE_MODEL,
    atlases: [{ canvas: { width: 2048, height: 2048 }, kind: 'core', cameraIds: ids, squarePx: ids.map(() => 820), layout: 'trimmed', shrinkShare: 0.25, droppedAuxIds: [] }],
    cameras: ids.map((cameraId, index) => camera(cameraId, index)),
    selection: { options: { stopRule: 'goal', goalPct: 98, minGainPct: 1, maxAux: 30, extraCandidates: false }, auxCameraIds: [], requiredAuxCount: 0, baseCoveragePct: 80, finalCoveragePct: 98, stopReason: 'goal', candidateCount: 40, idRenderSizePx: 1536 },
    images: [{ blobKey: `sets/${id}/images/0`, sha256: 'abc123', width: 1024, height: 1024, mime: 'image/png' }],
    sheetRequests: [{ provider: 'openai', modelId: IMAGE_MODEL, resolutionKey: '1K', quality: 'low' }],
    layerValues: { v: [0.5, 0.25, 0.5, 0.75, 0.5, 0.5] },
    status: 'ready',
  } as NewSetInput;
}

async function labelShare(image: Blob, palette: ReadonlyArray<{ hex: string }>): Promise<Record<string, number>> {
  const bitmap = await createImageBitmap(image);
  const { width, height } = bitmap; // read before close(), which zeroes them
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  const rgba = context.getImageData(0, 0, width, height).data;
  bitmap.close();
  const labels = classifyPixelsToPalette({ width, height, channels: 4, data: new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength) }, palette);
  return shareOf(labels);
}

function shareOf(labels: Uint8Array): Record<string, number> {
  const counts = new Map<string, number>();
  for (const label of labels) counts.set(label === NONE_LABEL ? 'none' : String(label), (counts.get(label === NONE_LABEL ? 'none' : String(label)) ?? 0) + 1);
  return Object.fromEntries([...counts.entries()].sort().map(([key, count]) => [key, Math.round((count / labels.length) * 10000) / 10000]));
}

// Mask-generation G12 and mask-mode K14: one real mask run (describe model + one sunburst image call, low, 1K) on the fixture model, then the Bake masks flow over the
// real project store and masks controller. The key is handed in by the test from the environment and held only by this page.
/** A zero-cost replay of the two runs: the describe replies in order and the returned image, instead of the providers (the fakes keep the real store, controller and merge). */
export interface MasksLiveReplay {
  describeReplies: string[];
  imageBase64: string;
}

export async function runLiveMasksProject(args: { apiKey: string; albedoBase64: string; quality: string; rerun?: boolean; replay?: MasksLiveReplay }): Promise<MasksProjectLiveResult> {
  const started = performance.now();
  const describeLog: Array<{ prompt: string; reply: string }> = [];
  const empty: MasksProjectLiveResult = { ok: false, steps: [], components: [], sheetBase64: '', atlasBase64: '', returnedBase64: '', returnedMime: '', returnedSize: { width: 0, height: 0 }, returnedLabelShare: {}, millis: 0 };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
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

    const opened = await openBrowserProjectStore(`live-masks-${Date.now()}`);
    if (!opened.ok) return { ...empty, errorMessage: opened.error.message };
    const store = opened.value;
    const created = await store.createProject({
      name: 'live masks', mesh: model.meshRecord, model: new Blob([glb]),
      generate: { prompt: '', referenceImages: [], channel: 'albedo', normalDetail: 2, provider: 'openai', modelId: IMAGE_MODEL, resolutionKey: '1K', atlasKey: '1K', atlasRender: 'grey', tileBorder: true, quality: 'low', mode: 'standard', customPlan: null, customSetups: [] },
    });
    if (!created.ok) return { ...empty, errorMessage: created.error.message };
    const projectId = created.value.id;
    const albedoSet = minimalAlbedoSet('albedo-set');
    if (!(await store.saveSet(projectId, albedoSet)).ok) return { ...empty, errorMessage: 'the source albedo set could not be stored' };
    const baked = await store.saveBake('albedo-set', fromBase64(args.albedoBase64), SIZE);
    if (!baked.ok) return { ...empty, errorMessage: baked.error.message };
    const applied = await store.applyPicture(projectId, baked.value.id, materials);
    if (!applied.ok) return { ...empty, errorMessage: applied.error.message };

    const backends = createBrowserBackends();
    const steps: string[] = [];
    const out: MasksProjectLiveResult = { ...empty, steps };
    const deps: MaskRunDeps = {
      renderer, model,
      engine: { chooseCameras, captureAtlas, captureLabelledSheet, validateReturned, createSession, createDefaultLayerValues },
      createImageGenerator: args.replay === undefined
        ? backends.createImageGenerator
        : (() => ({ generate: async () => ({ ok: true, value: { blob: fromBase64(args.replay!.imageBase64), mimeType: 'image/png' } }) })) as unknown as MaskRunDeps['createImageGenerator'],
      createPromptEnhancer: (provider) => {
        const real = args.replay === undefined
          ? backends.createPromptEnhancer(provider)
          : ({ enhance: async () => ({ ok: true, value: args.replay!.describeReplies[Math.min(describeLog.length, args.replay!.describeReplies.length - 1)]! }) } as unknown as ReturnType<MaskRunDeps['createPromptEnhancer']>);
        return {
          ...real,
          enhance: async (request, context) => {
            const answer = await real.enhance(request, context);
            describeLog.push({ prompt: request.prompt, reply: answer.ok ? answer.value : `ERROR: ${answer.error.message}` });
            return answer;
          },
        } as ReturnType<MaskRunDeps['createPromptEnhancer']>;
      },
      keys: { ensureUnlocked: async () => okVoid, resolveKey: async () => resolved(args.apiKey) } as unknown as MaskRunDeps['keys'],
      store,
      ensureMasksPackage: async () => undefined,
      matching: { loadTable: loadBaseMaterials, loadVectors: loadMaterialVectors },
      decodeImage: (blob) => createImageBitmap(blob),
      waitForPaint,
      report: (step) => void (steps[steps.length - 1] !== step && steps.push(step)),
      onSheetCaptured: (sheet) => void toBase64(sheet).then((text) => (out.sheetBase64 = text)),
      onComponents: (components) => void (out.components = components.map((component) => ({ ...component }))),
      onAtlasCaptured: (atlas) => void toBase64(atlas).then((text) => (out.atlasBase64 = text)),
      onImageReturned: (image) => void toBase64(image.blob).then((text) => { out.returnedBase64 = text; out.returnedMime = image.blob.type; }),
      signal: AbortSignal.timeout(540_000),
      newId: () => crypto.randomUUID(),
      now: () => new Date(),
    };
    const outcome = await runMaskGenerate(
      { projectId, prompt: '', provider: 'openai', modelId: IMAGE_MODEL, resolutionKey: '1K', sizePx: SIZE, atlasSizePx: SIZE, quality: args.quality, describe: DESCRIBE, describeLevel: null, enhancerImageMaxPx: 1024, materials },
      deps,
    );
    out.millis = Math.round(performance.now() - started);
    if (!outcome.ok) return { ...out, errorMessage: outcome.error.message, errorStep: outcome.step };
    const { set, session } = outcome.value;
    const plan = set.maskPlan!;
    const returnedBlob = fromBase64(out.returnedBase64);
    const bitmap = await createImageBitmap(returnedBlob);
    out.returnedSize = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    out.returnedLabelShare = await labelShare(returnedBlob, plan.palette);

    // K14: Bake masks over the real store and a real masks controller.
    const controller = createMasksController(createMasksPorts({ store, projectId, materials: () => materials, shownModel: () => model, readMesh: () => readUvMesh(model) }));
    await controller.load(undefined);
    const bake = await session.bake({ sizePx: SIZE });
    if (!bake.ok) return { ...out, errorMessage: bake.error.message, errorStep: 'bake' };
    const flatMaps = async (size: number) => ({
      rough: { width: size, height: size, channels: 1 as const, data: new Uint8Array(size * size) },
      metal: { width: size, height: size, channels: 1 as const, data: new Uint8Array(size * size) },
    });
    const flow = await bakeMasksFlow(set, bake.value, { store, masks: controller, readStartMaps: flatMaps, hiddenTexels: null });
    await controller.flush();
    const state = controller.state();
    const reloaded = await store.loadProject(projectId);
    if (state === null || !reloaded.ok) return { ...out, errorMessage: flow.ok ? 'the masks record is missing after the bake' : flow.error.message, errorStep: 'bake' };
    const labels = state.labels;
    const used = [...new Set(labels)].sort((a, b) => a - b);
    const record = reloaded.value.masks;
    const pictureBlob = async (pictureId: string | null | undefined): Promise<string> => {
      const picture = reloaded.value.pictures.find((candidate) => candidate.id === pictureId);
      const blob = picture === undefined ? null : await store.readBlob(projectId, picture.blobKey);
      return blob === null ? '' : toBase64(blob);
    };
    const labelsImage = await encodeGreyPng({ width: state.record.size, height: state.record.size, channels: 1, data: labels.map((label) => (label === NONE_LABEL ? 0 : Math.min(255, (label + 1) * 25))) });
    out.ok = flow.ok;
    out.bake = {
      sizePx: state.record.size,
      labelShare: shareOf(labels),
      usedLabels: used,
      paletteLabels: plan.palette.map((entry) => entry.label),
      roughBase64: await pictureBlob(record?.roughPictureId),
      metalBase64: await pictureBlob(record?.metalPictureId),
      labelsBase64: await toBase64(labelsImage),
      record,
      pictures: reloaded.value.pictures.map((picture) => ({ id: picture.id, channel: picture.origin?.kind ?? 'unknown', sources: JSON.stringify(picture.origin) })),
      flow: flow.ok ? 'ok' : flow.error.message,
    };
    session.dispose(); // one projection session at a time: the second run opens its own
    if (args.rerun === true) {
      // mask-generation R24: the second run on this project, which now has masks; its describe call lists the first run's rows
      const secondStarted = performance.now();
      const rowNamesBefore = state.record.core.rows.map((row) => row.name);
      const rowIdsBefore = [...state.record.componentIds];
      const logAt = describeLog.length;
      const second = await runMaskGenerate(
        { projectId, prompt: '', provider: 'openai', modelId: IMAGE_MODEL, resolutionKey: '1K', sizePx: SIZE, atlasSizePx: SIZE, quality: args.quality, describe: DESCRIBE, describeLevel: null, enhancerImageMaxPx: 1024, materials },
        deps,
      );
      const base = { describeCalls: describeLog.slice(logAt), rowNamesBefore, rowIdsBefore, componentNames: [] as string[], componentIds: [] as string[], rowNamesAfter: rowNamesBefore, rowIdsAfter: rowIdsBefore, reusedIds: [] as string[] };
      if (!second.ok) {
        out.rerun = { ...base, error: `${second.step}: ${second.error.message}`, millis: Math.round(performance.now() - secondStarted) };
      } else {
        const plan2 = second.value.set.maskPlan!;
        const bake2 = await second.value.session.bake({ sizePx: SIZE });
        const flow2 = bake2.ok ? await bakeMasksFlow(second.value.set, bake2.value, { store, masks: controller, readStartMaps: flatMaps, hiddenTexels: null }) : null;
        await controller.flush();
        const after = controller.state();
        second.value.session.dispose();
        out.rerun = {
          ...base,
          ...(!bake2.ok ? { error: `bake: ${bake2.error.message}` } : flow2 !== null && !flow2.ok ? { error: `bake: ${flow2.error.message}` } : {}),
          componentNames: plan2.components.map((component) => component.name),
          componentIds: plan2.components.map((component) => component.id),
          rowNamesAfter: after?.record.core.rows.map((row) => row.name) ?? [],
          rowIdsAfter: after === null ? [] : [...after.record.componentIds],
          reusedIds: plan2.components.map((component) => component.id).filter((id) => rowIdsBefore.includes(id)),
          millis: Math.round(performance.now() - secondStarted),
        };
      }
    }
    controller.dispose();
    return out;
  } finally {
    renderer.dispose();
  }
}

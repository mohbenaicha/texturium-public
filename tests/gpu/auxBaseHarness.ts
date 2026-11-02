import {
  DataTexture,
  FloatType,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  ShaderMaterial,
  WebGLRenderer,
  WebGLRenderTarget,
  type Texture,
} from 'three';
import { ensureUvs, loadModel } from '../../src/projection/engine/index';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { accumulateAuxBase, type AuxViewRecord } from '../../src/projection/engine/reproject/accumulateAuxBase';
import { buildCoreResources } from '../../src/projection/engine/reproject/buildCoreResources';
import { imageSourceOfBlob } from './imageSourceOfBlob';
import { createSolidTileImage } from './solidTileImage';

const ATLAS_PX = 2048;
const AUX_WEIGHT = 0.01;
const AUX_COLOUR = [0, 255, 0]; // every aux tile is solid green, so the base holds (0, w, 0, w) wherever an aux view landed

const decodeSrgb = (byte: number): number => {
  const s = byte / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
};

// A 1x1 stand-in for the aux base: one aux view of the given sRGB colour at cos = 1 (weight 0.01), or nothing.
export function createConstantAuxTexture(colour?: number[]): DataTexture {
  const weight = colour ? AUX_WEIGHT : 0;
  const data = new Float32Array([
    weight * decodeSrgb(colour?.[0] ?? 0),
    weight * decodeSrgb(colour?.[1] ?? 0),
    weight * decodeSrgb(colour?.[2] ?? 0),
    weight,
  ]);
  const texture = new DataTexture(data, 1, 1, RGBAFormat, FloatType);
  texture.minFilter = NearestFilter;
  texture.magFilter = NearestFilter;
  texture.needsUpdate = true;
  return texture;
}

// Copies a texture into a float target and reads it back (RGBA, bottom row first).
export function readTextureAsFloats(renderer: WebGLRenderer, texture: Texture, sizePx: number): Float32Array {
  const target = new WebGLRenderTarget(sizePx, sizePx, {
    type: FloatType,
    format: RGBAFormat,
    depthBuffer: false,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  const material = new ShaderMaterial({
    uniforms: { uSource: { value: texture } },
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: 'uniform sampler2D uSource; void main() { gl_FragColor = texelFetch(uSource, ivec2(gl_FragCoord.xy), 0); }',
  });
  const quad = new Mesh(new PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const previous = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.render(quad, new OrthographicCamera(-1, 1, 1, -1, 0, 1));
  const pixels = new Float32Array(sizePx * sizePx * 4);
  renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, pixels);
  renderer.setRenderTarget(previous);
  target.dispose();
  material.dispose();
  quad.geometry.dispose();
  return pixels;
}

export interface AuxBaseSummary {
  ok: boolean;
  errorCode?: string;
  auxCameraCount?: number;
  views?: AuxViewRecord[];
  accumulatedCount?: number;
  sizePx?: number;
  ledger?: Record<string, number>;
  nonEmptyPct?: number; // share of UV texels with any aux weight
  maxWeight?: number;
  minGreenRatio?: number; // smallest g / a over non-empty texels, expected 1 (linear)
  maxOtherRatio?: number; // largest r / a or b / a over non-empty texels, expected 0
}

// R16, R17: runs the entry-time chain on a fixture with a fixed number of aux views and inspects the aux base.
export async function accumulateAuxFixture(fileName: string, auxCount: number): Promise<AuxBaseSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  let model = loaded.value;
  if (model.meshRecord.uvSource === 'none') {
    const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
    if (!unwrapped.ok) return { ok: false, errorCode: unwrapped.error.code };
    model = unwrapped.value;
  }
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: auxCount, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const captured = await captureAtlas(renderer, model, chosen.value, ATLAS_PX);
    if (!captured.ok) return { ok: false, errorCode: captured.error.code };
    const cameras = captured.value.cameras;
    const colours = cameras.map((_, i) => (i < 6 ? [128, 128, 128] : AUX_COLOUR));
    const returned = await createSolidTileImage(ATLAS_PX, cameras, colours);
    const ledger = new AllocationLedger();
    const images = await imageSourceOfBlob(returned);
    const core = await buildCoreResources(renderer, model.geometry, cameras, images, [captured.value.atlas], ledger);
    if (!core.ok) return { ok: false, errorCode: core.error.code };
    const aux = await accumulateAuxBase(renderer, model.geometry, core.value, cameras.slice(6), [captured.value.atlas], images, ledger);
    if (!aux.ok) return { ok: false, errorCode: aux.error.code };

    const sizePx = aux.value.sizePx;
    const pixels = readTextureAsFloats(renderer, aux.value.target.texture, sizePx);
    let nonEmpty = 0;
    let maxWeight = 0;
    let minGreenRatio = Infinity;
    let maxOtherRatio = 0;
    for (let i = 0; i < sizePx * sizePx; i += 1) {
      const a = pixels[i * 4 + 3]!;
      if (a <= 1e-7) continue;
      nonEmpty += 1;
      if (a > maxWeight) maxWeight = a;
      minGreenRatio = Math.min(minGreenRatio, pixels[i * 4 + 1]! / a);
      maxOtherRatio = Math.max(maxOtherRatio, pixels[i * 4]! / a, pixels[i * 4 + 2]! / a);
    }
    const summary: AuxBaseSummary = {
      ok: true,
      auxCameraCount: cameras.length - 6,
      views: aux.value.views,
      accumulatedCount: aux.value.views.filter((view) => !view.skipped).length,
      sizePx,
      ledger: Object.fromEntries(ledger.entries().map((entry) => [entry.name, entry.bytes])),
      nonEmptyPct: (100 * nonEmpty) / (sizePx * sizePx),
      maxWeight,
      minGreenRatio: nonEmpty ? minGreenRatio : 0,
      maxOtherRatio,
    };
    aux.value.dispose();
    core.value.dispose();
    return summary;
  } finally {
    renderer.dispose();
  }
}

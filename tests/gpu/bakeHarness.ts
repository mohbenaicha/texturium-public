import {
  Color,
  DataTexture,
  FloatType,
  NearestFilter,
  PerspectiveCamera,
  RGBAFormat,
  Mesh,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  UnsignedByteType,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
  type BufferGeometry,
  type Camera,
  type Material,
} from 'three';
import { ensureUvs, loadModel, type CameraRecord } from '../../src/projection/engine/index';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { accumulateAuxBase, type AuxBaseResources } from '../../src/projection/engine/reproject/accumulateAuxBase';
import { bakeTexture } from '../../src/projection/engine/reproject/bakeTexture';
import { buildCoreResources, type CoreResources } from '../../src/projection/engine/reproject/buildCoreResources';
import { computeCoverageMask } from '../../src/projection/engine/reproject/coverageMask';
import { buildDebugProjection } from '../../src/projection/engine/reproject/debugProjection';
import { dilateIslandBorders } from '../../src/projection/engine/reproject/dilateIslandBorders';
import { createLiveBlendMaterial } from '../../src/projection/engine/reproject/liveBlendMaterial';
import { measureOverlap } from '../../src/projection/engine/reproject/measureOverlap';
import { addToActiveLayers, equalizeActiveLayers } from '../../src/projection/engine/weights/layerDrag';
import { createDefaultLayerValues, resetAllLayerValues, roundLayerValues } from '../../src/projection/engine/weights/layerValues';
import { sourceFromBitmap } from '../../src/projection/engine/reproject/imageSource';
import { createSolidTileImage } from './solidTileImage';

const ATLAS_PX = 2048;
const PALETTE = [[220, 60, 60], [60, 200, 60], [60, 60, 220], [220, 200, 60], [200, 60, 200], [60, 200, 200]];
const AUX_COLOUR = [230, 140, 40];
const NEUTRAL = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];
const VIEWS = [[30, 20], [150, 20], [270, 35]]; // azimuth, elevation (degrees) of the preview cameras
const PREVIEW_PX = 512;

// A ledger that remembers its highest total since resetWatch, so a test can read the transient peak of one call.
export class WatchedLedger extends AllocationLedger {
  private watchedMax = 0;
  override track(...args: Parameters<AllocationLedger['track']>): ReturnType<AllocationLedger['track']> {
    const result = super.track(...args);
    this.watchedMax = Math.max(this.watchedMax, this.totalBytes);
    return result;
  }
  resetWatch(): void {
    this.watchedMax = this.totalBytes;
  }
  get peakSinceReset(): number {
    return this.watchedMax;
  }
}

export const snapshotLedger = (ledger: AllocationLedger): Record<string, number> => Object.fromEntries(ledger.entries().map((entry) => [entry.name, entry.bytes]));

export interface Prepared {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  cameras: CameraRecord[];
  core: CoreResources;
  aux: AuxBaseResources;
  ledger: WatchedLedger;
  dispose(): void;
}

export async function sha256Hex(bytes: Uint8ClampedArray | Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// Entry-time chain on a fixture: UVs, cameras, atlas, a returned image of one solid colour per tile, core resources, aux base.
export async function prepareFixture(fileName: string, auxCount: number): Promise<Prepared | { errorCode: string }> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { errorCode: loaded.error.code };
  let model = loaded.value;
  if (model.meshRecord.uvSource === 'none') {
    const unwrapped = await ensureUvs(model, { resolution: 2048, paddingTexels: 3 });
    if (!unwrapped.ok) return { errorCode: unwrapped.error.code };
    model = unwrapped.value;
  }
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: auxCount, maxAux: 30, extraCandidates: false });
  if (!chosen.ok) return { errorCode: chosen.error.code };
  const captured = await captureAtlas(renderer, model, chosen.value, ATLAS_PX);
  if (!captured.ok) return { errorCode: captured.error.code };
  const cameras = captured.value.cameras;
  // Decode the returned image once and hand the bitmap to both entry-time steps.
  const returned = await createImageBitmap(await createSolidTileImage(ATLAS_PX, cameras, cameras.map((_, i) => PALETTE[i] ?? AUX_COLOUR)));
  const ledger = new WatchedLedger();
  const images = sourceFromBitmap(returned);
  const core = await buildCoreResources(renderer, model.geometry, cameras, images, [captured.value.atlas], ledger);
  if (!core.ok) return { errorCode: core.error.code };
  const aux = await accumulateAuxBase(renderer, model.geometry, core.value, cameras.slice(6), [captured.value.atlas], images, ledger);
  if (!aux.ok) return { errorCode: aux.error.code };
  return {
    renderer,
    geometry: model.geometry,
    cameras,
    core: core.value,
    aux: aux.value,
    ledger,
    dispose() {
      aux.value.dispose();
      core.value.dispose();
      returned.close();
      renderer.dispose();
    },
  };
}

export interface BakeSummary {
  ok: boolean;
  errorCode?: string;
  sizePx?: number;
  pixelCount?: number;
  hashFirst?: string;
  hashSecond?: string;
  hashAfterEdit?: string;
  hashAfterRoundedEdit?: string;
  hashAfterReset?: string;
  coveredPctAfterEdit?: number;
  unfilledPct?: number;
  filledPct?: number;
  coveredPct?: number;
  opaqueCount?: number; // texels with alpha 255 after dilation
  meshTexels?: number;
  ledgerBefore?: Record<string, number>;
  ledgerAfter?: Record<string, number>;
  bakePeakExtraBytes?: number;
  cpuCopiesReleased?: boolean; // the depth, reach and atlas pixels were dropped from CPU memory once the bakes had used them
}

// R30, R31, R36: bakes a fixture twice, then with one layer raised, then back at neutral, and reports hashes, fill shares and the ledger.
export async function bakeFixture(fileName: string, auxCount: number, sizePx: number): Promise<BakeSummary> {
  const prepared = await prepareFixture(fileName, auxCount);
  if ('errorCode' in prepared) return { ok: false, errorCode: prepared.errorCode };
  const { renderer, geometry, core, aux, ledger } = prepared;
  try {
    const bake = (values: number[]) => bakeTexture(renderer, geometry, core, aux.target.texture, values, sizePx, ledger, {}, undefined, undefined, { fill: true });
    const ledgerBefore = snapshotLedger(ledger);
    ledger.resetWatch();
    const first = bake(NEUTRAL);
    if (!first.ok) return { ok: false, errorCode: first.error.code };
    const bakePeakExtraBytes = ledger.peakSinceReset - ledger.totalBytes;
    const second = bake(NEUTRAL);
    // A drag raises layer 0 (to 0.8); a second drag lands at 0.80004 and is rounded to the same stored value when it ends.
    const dragged = addToActiveLayers(createDefaultLayerValues(), [true, false, false, false, false, false], 0.3);
    const draggedLonger = addToActiveLayers(createDefaultLayerValues(), [true, false, false, false, false, false], 0.30004);
    const edited = bake(dragged.v);
    const editedRounded = bake(roundLayerValues(draggedLonger).v);
    const reset = bake(resetAllLayerValues().v);
    if (!second.ok || !edited.ok || !editedRounded.ok || !reset.ok) return { ok: false, errorCode: 'internal' };
    let opaqueCount = 0;
    for (let t = 0; t < sizePx * sizePx; t += 1) if (first.value.pixels[t * 4 + 3] === 255) opaqueCount += 1;
    return {
      ok: true,
      sizePx: first.value.sizePx,
      pixelCount: first.value.pixels.length / 4,
      hashFirst: await sha256Hex(first.value.pixels),
      hashSecond: await sha256Hex(second.value.pixels),
      hashAfterEdit: await sha256Hex(edited.value.pixels),
      hashAfterRoundedEdit: await sha256Hex(editedRounded.value.pixels),
      hashAfterReset: await sha256Hex(reset.value.pixels),
      coveredPctAfterEdit: edited.value.fillStats.coveredPct,
      unfilledPct: first.value.fillStats.unfilledPct,
      filledPct: first.value.fillStats.filledPct,
      coveredPct: first.value.fillStats.coveredPct,
      meshTexels: first.value.fillStats.meshTexels,
      opaqueCount,
      ledgerBefore,
      ledgerAfter: snapshotLedger(ledger),
      bakePeakExtraBytes,
      cpuCopiesReleased: [core.depth, core.reach, core.coreAtlas].every((texture) => (texture.image as { data: unknown }).data === null),
    };
  } finally {
    prepared.dispose();
  }
}

const UV_PASS_FRAGMENT = 'in vec2 vUv; void main() { gl_FragColor = vec4(vUv, 0.0, 1.0); }';
const UV_PASS_VERTEX = 'out vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const MASK_FRAGMENT = 'in vec2 vUv; uniform sampler2D uMask; void main() { gl_FragColor = vec4(vec3(texture(uMask, vUv).r), 1.0); }';

export function previewCamera(geometry: BufferGeometry, azimuthDeg: number, elevationDeg: number): Camera {
  geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere!;
  const azimuth = (azimuthDeg * Math.PI) / 180;
  const elevation = (elevationDeg * Math.PI) / 180;
  const distance = sphere.radius * 3;
  const camera = new PerspectiveCamera(40, 1, distance - sphere.radius * 1.5, distance + sphere.radius * 1.5);
  camera.position.copy(sphere.center).add(new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation)).multiplyScalar(distance));
  camera.lookAt(sphere.center);
  camera.updateMatrixWorld();
  return camera;
}

// Renders the model with one material from one camera. Bytes are sRGB-encoded RGBA; floats are raw RGBA. Rows run bottom-up.
export function renderModel(renderer: WebGLRenderer, geometry: BufferGeometry, material: Material, camera: Camera, asFloat: boolean): Uint8Array | Float32Array {
  const target = new WebGLRenderTarget(PREVIEW_PX, PREVIEW_PX, {
    type: asFloat ? FloatType : UnsignedByteType,
    format: RGBAFormat,
    generateMipmaps: false,
    minFilter: NearestFilter,
    magFilter: NearestFilter,
  });
  target.texture.colorSpace = asFloat ? target.texture.colorSpace : SRGBColorSpace;
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const previousTarget = renderer.getRenderTarget();
  const previousClear = renderer.getClearColor(new Color());
  const previousAlpha = renderer.getClearAlpha();
  const pixels = asFloat ? new Float32Array(PREVIEW_PX * PREVIEW_PX * 4) : new Uint8Array(PREVIEW_PX * PREVIEW_PX * 4);
  try {
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, PREVIEW_PX, PREVIEW_PX, pixels);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClear, previousAlpha);
    target.dispose();
  }
  return pixels;
}

export interface PreviewComparison {
  ok: boolean;
  errorCode?: string;
  samples?: number;
  meanAbsDiff?: number; // mean over points and channels, 0-255 scale
  fractionWithin8?: number; // share of points whose largest channel difference is at most 8
}

// R33: the live blend seen on screen against the baked texel under the same surface point, over three views.
export async function compareBakeToPreview(fileName: string, auxCount: number, sizePx: number): Promise<PreviewComparison> {
  const prepared = await prepareFixture(fileName, auxCount);
  if ('errorCode' in prepared) return { ok: false, errorCode: prepared.errorCode };
  const { renderer, geometry, core, aux, ledger, cameras } = prepared;
  try {
    const baked = bakeTexture(renderer, geometry, core, aux.target.texture, NEUTRAL, sizePx, ledger, {}, undefined, undefined, { fill: true });
    if (!baked.ok) return { ok: false, errorCode: baked.error.code };
    const debug = buildDebugProjection(renderer, geometry, core, cameras.slice(6), 2048, ledger);
    if (!debug.ok) return { ok: false, errorCode: debug.error.code };
    const live = createLiveBlendMaterial(core, aux.target.texture);
    live.uniforms.uUnlit!.value = 1;
    const uvPass = new ShaderMaterial({ vertexShader: UV_PASS_VERTEX, fragmentShader: UV_PASS_FRAGMENT });
    let samples = 0;
    let within8 = 0;
    let diffSum = 0;
    for (const [azimuth, elevation] of VIEWS) {
      const camera = previewCamera(geometry, azimuth!, elevation!);
      const liveBytes = renderModel(renderer, geometry, live, camera, false) as Uint8Array;
      const uvs = renderModel(renderer, geometry, uvPass, camera, true) as Float32Array;
      const reached = renderModel(renderer, geometry, debug.value.material, camera, false) as Uint8Array;
      for (let p = 0; p < PREVIEW_PX * PREVIEW_PX; p += 1) {
        if (uvs[p * 4 + 3] !== 1 || reached[p * 4]! < 250) continue;
        const x = Math.min(sizePx - 1, Math.floor(uvs[p * 4]! * sizePx));
        const y = Math.min(sizePx - 1, Math.floor(uvs[p * 4 + 1]! * sizePx));
        let largest = 0;
        for (let c = 0; c < 3; c += 1) {
          const difference = Math.abs(liveBytes[p * 4 + c]! - baked.value.pixels[(y * sizePx + x) * 4 + c]!);
          diffSum += difference;
          largest = Math.max(largest, difference);
        }
        samples += 1;
        if (largest <= 8) within8 += 1;
      }
    }
    uvPass.dispose();
    live.dispose();
    debug.value.dispose();
    return { ok: true, samples, meanAbsDiff: diffSum / (samples * 3), fractionWithin8: within8 / samples };
  } finally {
    prepared.dispose();
  }
}

export interface CoverageSummary {
  ok: boolean;
  errorCode?: string;
  corePct?: number; // share of UV texels the six core cameras reach
  fullPct?: number; // with the aux cameras added
  coreOutsideFull?: number; // texels in the core mask missing from the full mask (expected 0)
  viewAgreement?: number[]; // per preview view: share of pixels where the debug projection and the mask image agree
  debugOnlyBlackOrWhite?: boolean;
  debugResidentBytes?: number;
  debugPeakExtraBytes?: number;
  debugFreedBytes?: number; // ledger total after dispose minus the total before (expected 0)
  mapSizePx?: number;
}

async function readMask(bitmap: ImageBitmap): Promise<Uint8Array> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  const mask = new Uint8Array(bitmap.width * bitmap.height);
  for (let t = 0; t < mask.length; t += 1) mask[t] = data[t * 4]! > 127 ? 1 : 0;
  return mask;
}

// R32, R33, R36: coverage mask against the debug projection on a fixture, plus the debug projection's memory.
export async function coverageFixture(fileName: string, auxCount: number, sizePx: number): Promise<CoverageSummary> {
  const prepared = await prepareFixture(fileName, auxCount);
  if ('errorCode' in prepared) return { ok: false, errorCode: prepared.errorCode };
  const { renderer, geometry, core, ledger, cameras } = prepared;
  try {
    const auxCameras = cameras.slice(6);
    const coreMask = await computeCoverageMask(renderer, geometry, core, [], sizePx, ledger);
    const fullMask = await computeCoverageMask(renderer, geometry, core, auxCameras, sizePx, ledger);
    if (!coreMask.ok || !fullMask.ok) return { ok: false, errorCode: coreMask.ok ? (fullMask as { error: { code: string } }).error.code : coreMask.error.code };
    const coreTexels = await readMask(coreMask.value);
    const fullTexels = await readMask(fullMask.value);
    let coreCount = 0;
    let fullCount = 0;
    let coreOutsideFull = 0;
    for (let t = 0; t < fullTexels.length; t += 1) {
      coreCount += coreTexels[t]!;
      fullCount += fullTexels[t]!;
      if (coreTexels[t] && !fullTexels[t]) coreOutsideFull += 1;
    }

    const steady = ledger.totalBytes;
    ledger.resetWatch();
    const debug = buildDebugProjection(renderer, geometry, core, auxCameras, sizePx, ledger);
    if (!debug.ok) return { ok: false, errorCode: debug.error.code };
    const debugResidentBytes = ledger.totalBytes - steady;
    const debugPeakExtraBytes = ledger.peakSinceReset - steady;

    // The mask image as a texture: bitmap row 0 is the top (v = 1), texture row 0 is v = 0.
    const maskPixels = new Uint8Array(sizePx * sizePx * 4);
    for (let y = 0; y < sizePx; y += 1) {
      for (let x = 0; x < sizePx; x += 1) maskPixels[(y * sizePx + x) * 4] = fullTexels[(sizePx - 1 - y) * sizePx + x]! * 255;
    }
    const maskTexture = new DataTexture(maskPixels, sizePx, sizePx, RGBAFormat, UnsignedByteType);
    maskTexture.minFilter = NearestFilter;
    maskTexture.magFilter = NearestFilter;
    maskTexture.needsUpdate = true;
    const maskView = new ShaderMaterial({ vertexShader: UV_PASS_VERTEX, fragmentShader: MASK_FRAGMENT, uniforms: { uMask: { value: maskTexture } } });
    const viewAgreement: number[] = [];
    let debugOnlyBlackOrWhite = true;
    for (const [azimuth, elevation] of VIEWS) {
      const camera = previewCamera(geometry, azimuth!, elevation!);
      const fromDebug = renderModel(renderer, geometry, debug.value.material, camera, false) as Uint8Array;
      const fromMask = renderModel(renderer, geometry, maskView, camera, false) as Uint8Array;
      let compared = 0;
      let agreed = 0;
      for (let p = 0; p < PREVIEW_PX * PREVIEW_PX; p += 1) {
        const r = fromDebug[p * 4]!;
        if (fromDebug[p * 4 + 3] === 0) continue; // background
        if ((r !== 0 && r !== 255) || fromDebug[p * 4 + 1] !== r || fromDebug[p * 4 + 2] !== r) debugOnlyBlackOrWhite = false;
        compared += 1;
        if (r === fromMask[p * 4]) agreed += 1;
      }
      viewAgreement.push(agreed / compared);
    }
    maskView.dispose();
    maskTexture.dispose();
    debug.value.dispose();
    return {
      ok: true,
      corePct: (100 * coreCount) / fullTexels.length,
      fullPct: (100 * fullCount) / fullTexels.length,
      coreOutsideFull,
      viewAgreement,
      debugOnlyBlackOrWhite,
      debugResidentBytes,
      debugPeakExtraBytes,
      debugFreedBytes: ledger.totalBytes - steady,
      mapSizePx: core.mapSizePx,
    };
  } finally {
    prepared.dispose();
  }
}

// R30: the island-border dilation on a 16 x 16 test image with two opaque texels side by side.
export function dilateFixture(): { ok: boolean; pixels: number[]; ledgerAfter: Record<string, number> } {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const sizePx = 16;
    const ledger = new AllocationLedger();
    const color = new Uint8ClampedArray(sizePx * sizePx * 4);
    color.set([255, 0, 0, 255], (8 * sizePx + 8) * 4);
    color.set([0, 0, 255, 255], (8 * sizePx + 9) * 4);
    const result = dilateIslandBorders(renderer, color, sizePx, ledger);
    return { ok: result.ok, pixels: result.ok ? Array.from(result.value) : [], ledgerAfter: snapshotLedger(ledger) };
  } finally {
    renderer.dispose();
  }
}

export interface OverlapSummary {
  ok: boolean;
  errorCode?: string;
  area?: number[][];
  meanG?: number[][];
  symmetric?: boolean; // area[i][j] equals area[j][i] everywhere
  ledgerAfter?: Record<string, number>;
  ledgerBefore?: Record<string, number>;
  equalizedValues?: number[];
  hashDefault?: string;
  hashEqualized?: string;
  coveredPctDefault?: number;
  coveredPctEqualized?: number;
}

// R43, R26: the overlap table of a fixture's six core layers, then one full-strength equalize of all six and the bakes around it.
export async function overlapFixture(fileName: string, auxCount: number, bakeSizePx: number): Promise<OverlapSummary> {
  const prepared = await prepareFixture(fileName, auxCount);
  if ('errorCode' in prepared) return { ok: false, errorCode: prepared.errorCode };
  const { renderer, geometry, core, aux, ledger } = prepared;
  try {
    const ledgerBefore = snapshotLedger(ledger);
    const table = measureOverlap(renderer, geometry, core, ledger);
    if (!table.ok) return { ok: false, errorCode: table.error.code };
    const { area, meanG } = table.value;
    const equalized = equalizeActiveLayers(createDefaultLayerValues(), [true, true, true, true, true, true], 1, table.value);
    const bake = (values: number[]) => bakeTexture(renderer, geometry, core, aux.target.texture, values, bakeSizePx, ledger, {}, undefined, undefined, { fill: true });
    const defaultBake = bake(createDefaultLayerValues().v);
    const equalizedBake = bake(equalized.v);
    if (!defaultBake.ok || !equalizedBake.ok) return { ok: false, errorCode: 'internal' };
    return {
      ok: true,
      area,
      meanG,
      symmetric: area.every((row, i) => row.every((value, j) => value === area[j]![i])),
      ledgerBefore,
      ledgerAfter: snapshotLedger(ledger),
      equalizedValues: equalized.v,
      hashDefault: await sha256Hex(defaultBake.value.pixels),
      hashEqualized: await sha256Hex(equalizedBake.value.pixels),
      coveredPctDefault: defaultBake.value.fillStats.coveredPct,
      coveredPctEqualized: equalizedBake.value.fillStats.coveredPct,
    };
  } finally {
    prepared.dispose();
  }
}

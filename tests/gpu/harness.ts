// Dev-only entry for GPU tests. Tests drive it through `page.evaluate` on `window.harness`;
// the app itself exposes nothing on `window`.
import {
  Camera,
  FloatType,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';
import {
  checkGpuSupport,
  DEFAULT_SELECTION_OPTIONS,
  ensureUvs,
  loadModel,
  type GpuSupport,
  type UnwrapOptions,
} from '../../src/projection/engine/index';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { DEFAULT_LAYOUT_POLICY } from '../../src/projection/engine/capture/layout/layoutPolicy';
import { buildCoreResources } from '../../src/projection/engine/reproject/buildCoreResources';
import { createLiveBlendMaterial, setLayerValue } from '../../src/projection/engine/reproject/liveBlendMaterial';
import edgeMultiplierGlsl from '../../src/projection/engine/reproject/shaders/edgeMultiplier.glsl?raw';
import { LAYER_PROJECTION_GLSL } from '../../src/projection/engine/reproject/layerProjectionShader';
import { edgeProfile } from '../../src/projection/engine/weights/edgeProfile';
import { edgeTaper } from '../../src/projection/engine/weights/edgeTaper';
import { computeFaceAreasAndNormals } from '../../src/projection/engine/rig/computeFaceCoverage';
import { createSphereModel } from '../support/sphereModel';
import { accumulateAuxFixture, createConstantAuxTexture } from './auxBaseHarness';
import { brushBakeFixture, brushBlendFixture, brushScript, brushUndoFixture, paintedThenRemovedFixture } from './brushHarness';
import { brushBench } from './brushBench';
import { layerCoverageFixture, layerCoverageRebuildFixture } from './layerCoverageHarness';
import { reliefDepthFixture, reliefMappingFixture } from './reliefHarness';
import { layerWeightPreviewFixture } from './layerWeightPreviewHarness';
import { captureSheetFixture } from './captureSheetHarness';
import { multiImageSessionFixture } from './multiImageSessionHarness';
import { runLiveCustomPreset } from './customLiveHarness';
import { runLiveMasks } from './masksLiveHarness';
import { runLiveMasksProject } from './masksProjectLiveHarness';
import { runLiveNormal } from './normalLiveHarness';
import { runLiveHeight } from './heightLiveHarness';
import { runLiveGeneration } from './generationLiveHarness';
import { sessionCacheFixture, sessionContextLossFixture, sessionEditFixture, sessionExportFixture, sessionLifecycleFixture, sessionMemoryFixture, sessionPresetFixture, sessionResetUndoFixture, sessionRobustnessFixture, sessionStrokeRollbackFixture, sessionVramFixture } from './sessionHarness';
import { bakeFixture, compareBakeToPreview, coverageFixture, dilateFixture, overlapFixture } from './bakeHarness';
import { bakeStartFixture } from './bakeStartHarness';
import { liveTexturePatchFixture, liveTextureReplaceFixture } from './maskLiveTextureHarness';
import { compareDepthStorage } from './depthStorageHarness';
import { compareOutlineRender } from './outlineHarness';
import { exportAtlasFixture } from './atlasExportHarness';
import { bakeMaterialBalls } from './materialBallBakeHarness';
import { snapshotLookFixture } from './snapshotLookHarness';
import { bakeSavedImage } from './savedImageBakeHarness';
import { makeProbePictures, runEnhanceProbe, runImageProbe } from './liveProbeHarness';
import { createSolidTileImage } from './solidTileImage';
import { subWindowFixture } from './subWindowHarness';
import { silhouetteFitFixture } from './silhouetteFitHarness';
import { runFillExperiment } from './fillExperimentHarness';
import { runFillRoundTrip } from './fillRoundTripHarness';
import { runScaleUpExperiment } from './scaleUpExperimentHarness';
import { geometryFixture } from './imageopsGeometryHarness';
import { filterFixture } from './imageopsFilterHarness';
import { paintSpikeFixture } from './paintSpikeHarness';
import { paintStampsFixture } from './paintStampsHarness';
import { tileJournalFixture } from './tileJournalHarness';
import { paintSessionFixture } from './paintSessionHarness';
import { clonePlacementFixture } from './clonePlacementHarness';
import { cloneLayerFixture } from './cloneLayerHarness';
import { cloneEngineFixture } from './cloneEngineHarness';
import { previewPixelsFixture } from './previewPixelsHarness';
import { deriveFixture } from './imageopsDeriveHarness';
import { runTrimExperiment } from './trimExperimentHarness';
import { measureTexelVisibility } from './visibilityProbe';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';
import { buildCandidates } from '../../src/projection/engine/rig/buildCandidates';
import { fitFrustumToPixelBounds } from '../../src/projection/engine/rig/fitFrustum';
import { measureCandidateCoverage } from '../../src/projection/engine/rig/measureCandidateCoverage';
import { renderTriangleIds } from '../../src/projection/engine/rig/renderTriangleIds';
import type { CurvePoint, SelectionOptions } from '../../src/projection/engine/rig/rigTypes';
import { selectViews } from '../../src/projection/engine/rig/selectViews';
import { imageSourceOfBlob } from './imageSourceOfBlob';

export interface GpuProbe {
  hasWebGl2: boolean;
  hasColorBufferFloat: boolean;
  renderer: string;
}

function probeGpu(): GpuProbe {
  const canvas = document.getElementById('harness-canvas') as HTMLCanvasElement;
  const gl = canvas.getContext('webgl2');
  if (!gl) return { hasWebGl2: false, hasColorBufferFloat: false, renderer: 'none' };
  const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
  const renderer = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : 'unknown';
  return { hasWebGl2: true, hasColorBufferFloat: gl.getExtension('EXT_color_buffer_float') !== null, renderer };
}

function checkRealRendererSupport(): GpuSupport {
  const canvas = document.createElement('canvas');
  const renderer = new WebGLRenderer({ canvas });
  const support = checkGpuSupport(renderer);
  renderer.dispose();
  return support;
}

export interface UnwrapSummary {
  ok: boolean;
  errorCode?: string;
  vertsBefore?: number;
  vertsAfter?: number;
  uvMin?: number;
  uvMax?: number;
  progressPhases: string[];
  lastFraction: number;
  uvSource?: string;
}

// R3: runs the real xatlas Web Worker on a fixture served by the dev server.
async function unwrapFixture(fileName: string, options: UnwrapOptions, abortAfterFirstProgress = false): Promise<UnwrapSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code, progressPhases: [], lastFraction: 0 };
  const controller = new AbortController();
  const progressPhases: string[] = [];
  let lastFraction = 0;
  const result = await ensureUvs(loaded.value, options, {
    signal: controller.signal,
    onProgress: ({ phase, fraction }) => {
      if (!progressPhases.includes(phase)) progressPhases.push(phase);
      lastFraction = fraction;
      if (abortAfterFirstProgress) controller.abort();
    },
  });
  if (!result.ok) return { ok: false, errorCode: result.error.code, progressPhases, lastFraction };
  const uv = result.value.geometry.getAttribute('uv').array as Float32Array;
  let uvMin = Infinity;
  let uvMax = -Infinity;
  for (const value of uv) {
    uvMin = Math.min(uvMin, value);
    uvMax = Math.max(uvMax, value);
  }
  return {
    ok: true,
    vertsBefore: result.value.meshRecord.unwrap?.vertsBefore ?? 0,
    vertsAfter: result.value.meshRecord.vertexCount,
    uvMin,
    uvMax,
    progressPhases,
    lastFraction,
    uvSource: result.value.meshRecord.uvSource,
  };
}

export interface SelectionSummary {
  ok: boolean;
  errorCode?: string;
  candidateCount?: number;
  auxCount?: number;
  baseCoveragePct?: number;
  finalCoveragePct?: number;
  stopReason?: string;
  curve?: CurvePoint[];
  coreFits?: { clipped: boolean; fill: number }[];
}

// R4, R6, R7: triangle-id renders, greedy selection and core frustum fit on a fixture served by the dev server.
async function selectFixture(
  fileName: string,
  options: SelectionOptions,
  abortImmediately = false,
): Promise<SelectionSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const sizePx = 1536;
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const candidates = buildCandidates(loaded.value.bounds, options.extraCandidates);
    const controller = new AbortController();
    if (abortImmediately) controller.abort();
    const measured = measureCandidateCoverage(renderer, loaded.value.geometry, candidates, sizePx, { signal: controller.signal });
    if (!measured.ok) return { ok: false, errorCode: measured.error.code };
    const selection = selectViews({
      coverage: measured.value.coverage,
      faceAreas: measured.value.faces.areas,
      coreCount: 6,
      labels: candidates.map((candidate) => candidate.name),
      options,
    });
    const fitted = candidates.slice(0, 6).map((camera, i) => {
      const silhouette = measured.value.silhouettes[i];
      return silhouette ? fitFrustumToPixelBounds(camera, silhouette, sizePx) : camera;
    });
    const refit = renderTriangleIds(renderer, loaded.value.geometry, fitted, sizePx);
    const coreFits = refit.ok
      ? refit.value.map((render) => {
          const b = render.bounds ?? { minX: 0, minY: 0, maxX: -1, maxY: -1 };
          return {
            clipped: b.minX === 0 || b.minY === 0 || b.maxX === sizePx - 1 || b.maxY === sizePx - 1,
            fill: Math.max(b.maxX - b.minX + 1, b.maxY - b.minY + 1) / sizePx,
          };
        })
      : [];
    return {
      ok: true,
      candidateCount: candidates.length,
      auxCount: selection.auxIndices.length,
      baseCoveragePct: selection.baseCoveragePct,
      finalCoveragePct: selection.finalCoveragePct,
      stopReason: selection.stopReason,
      curve: selection.curve,
      coreFits,
    };
  } finally {
    renderer.dispose();
  }
}

export interface ChooseCamerasSummary {
  ok: boolean;
  errorCode?: string;
  cameras?: { id: string; role: string; layerIndex?: number; half: number; initialHalf: number; frustumSymmetric: boolean }[];
  auxCameraIds?: string[];
  requiredAuxCount?: number;
  candidateCount?: number;
  idRenderSizePx?: number;
  baseCoveragePct?: number;
  finalCoveragePct?: number;
  stopReason?: string;
  diagnostics?: { allCandidatesPct: number; baseAnyAnglePct: number; allAnyAnglePct: number };
}

// R4-R8, R15: the public chooseCameras call on a fixture that has its own UVs.
async function chooseCamerasFixture(
  fileName: string,
  options: SelectionOptions,
  abortImmediately = false,
): Promise<ChooseCamerasSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const controller = new AbortController();
    if (abortImmediately) controller.abort();
    const result = chooseCameras(renderer, loaded.value, options, { signal: controller.signal });
    if (!result.ok) return { ok: false, errorCode: result.error.code };
    const { selection, cameras, diagnostics } = result.value;
    const initialHalf = loaded.value.bounds.radius * 1.02;
    return {
      ok: true,
      cameras: cameras.map((camera) => ({
        id: camera.id,
        role: camera.role,
        ...(camera.layerIndex === undefined ? {} : { layerIndex: camera.layerIndex }),
        half: camera.frustum.right,
        initialHalf,
        frustumSymmetric:
          camera.frustum.left === -camera.frustum.right &&
          camera.frustum.bottom === -camera.frustum.top &&
          camera.frustum.top === camera.frustum.right,
      })),
      auxCameraIds: selection.auxCameraIds,
      requiredAuxCount: selection.requiredAuxCount,
      candidateCount: selection.candidateCount,
      idRenderSizePx: selection.idRenderSizePx,
      baseCoveragePct: selection.baseCoveragePct,
      finalCoveragePct: selection.finalCoveragePct,
      stopReason: selection.stopReason,
      diagnostics,
    };
  } finally {
    renderer.dispose();
  }
}

export interface CaptureSummary {
  ok: boolean;
  errorCode?: string;
  pngWidth?: number;
  pngHeight?: number;
  cameraCount?: number;
  auxCount?: number;
  cropRectsInsideAtlas?: boolean;
  cameraIdsInOrder?: boolean;
  tilesWithModel?: number;
  tileModelFractions?: number[]; // share of each content rect that is not background, per camera
  nonBackgroundOutsideTiles?: number;
  nonGreyPixels?: number;
  backgroundPixel?: number[];
  minAlpha?: number;
  coreTilePx?: number[];
  layout?: 'trimmed' | 'square';
  coreScaleRatios?: number[]; // square side of each core view over its weight square
  droppedAuxCount?: number;
  tileEdgeModelPixels?: number; // model pixels on the outer ring of any tile: 0 when the trim never cuts the silhouette
}

export interface FillCaptureSummary {
  ok: boolean;
  errorCode?: string;
  selectedAuxIds?: string[];
  requiredAuxCount?: number;
  atlasCameraIds?: string[];
  atlasSquareCount?: number;
  capturedCameraIds?: string[];
  droppedAuxIds?: string[];
}

// R50: the default (Hunyuan) selection of the elder with its fill views, captured; reports how the three captured lists and the dropped ids agree.
async function captureFillFixture(fileName: string, atlasPx: number): Promise<FillCaptureSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, loaded.value, DEFAULT_SELECTION_OPTIONS);
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const captured = await captureAtlas(renderer, loaded.value, chosen.value, atlasPx);
    if (!captured.ok) return { ok: false, errorCode: captured.error.code };
    const { atlas, cameras } = captured.value;
    return {
      ok: true,
      selectedAuxIds: chosen.value.selection.auxCameraIds,
      requiredAuxCount: chosen.value.selection.requiredAuxCount,
      atlasCameraIds: atlas.cameraIds,
      atlasSquareCount: atlas.squarePx.length,
      capturedCameraIds: cameras.map((camera) => camera.id),
      droppedAuxIds: atlas.droppedAuxIds,
    };
  } finally {
    renderer.dispose();
  }
}

// R9, R10, R49: unwraps T, chooses cameras, captures the atlas and inspects the decoded PNG.
async function captureFixture(fileName: string, atlasPx: number, abortImmediately = false): Promise<CaptureSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const unwrapped = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  if (!unwrapped.ok) return { ok: false, errorCode: unwrapped.error.code };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, unwrapped.value, { stopRule: 'goal', goalPct: 98, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const controller = new AbortController();
    if (abortImmediately) controller.abort();
    const captured = await captureAtlas(renderer, unwrapped.value, chosen.value, atlasPx, { signal: controller.signal });
    if (!captured.ok) return { ok: false, errorCode: captured.error.code };
    const bitmap = await createImageBitmap(captured.value.png);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    const inside = new Uint8Array(bitmap.width * bitmap.height);
    let tilesWithModel = 0;
    let tileEdgeModelPixels = 0;
    const tileModelFractions: number[] = [];
    let cropRectsInsideAtlas = true;
    for (const camera of captured.value.cameras) {
      const { x, y, w, h } = camera.cropRect;
      if (x < 0 || y < 0 || x + w > 1 || y + h > 1) cropRectsInsideAtlas = false;
      const x0 = Math.round(x * atlasPx);
      const y0 = Math.round(y * atlasPx);
      const width = Math.round(w * atlasPx);
      const height = Math.round(h * atlasPx);
      let modelPixels = 0;
      for (let row = y0; row < y0 + height; row += 1) {
        for (let column = x0; column < x0 + width; column += 1) {
          const i = row * bitmap.width + column;
          inside[i] = 1;
          if (pixels[i * 4] !== 0x30) {
            modelPixels += 1;
            if (row === y0 || row === y0 + height - 1 || column === x0 || column === x0 + width - 1) tileEdgeModelPixels += 1;
          }
        }
      }
      tileModelFractions.push(Math.round((modelPixels / (width * height)) * 1000) / 1000);
      if (modelPixels > width * height * 0.02) tilesWithModel += 1;
    }
    let nonGreyPixels = 0;
    let nonBackgroundOutsideTiles = 0;
    let minAlpha = 255;
    for (let i = 0; i < bitmap.width * bitmap.height; i += 1) {
      const r = pixels[i * 4]!;
      if (r !== pixels[i * 4 + 1] || r !== pixels[i * 4 + 2]) nonGreyPixels += 1;
      minAlpha = Math.min(minAlpha, pixels[i * 4 + 3]!);
      if (inside[i] === 0 && r !== 0x30) nonBackgroundOutsideTiles += 1;
    }
    const ids = captured.value.atlas.cameraIds;
    const auxNumbers = ids.slice(6).map((id) => Number(id.slice(4)));
    return {
      ok: true,
      pngWidth: bitmap.width,
      pngHeight: bitmap.height,
      cameraCount: captured.value.cameras.length,
      auxCount: chosen.value.selection.auxCameraIds.length,
      cropRectsInsideAtlas,
      // Core 0-5 in layer order, then the kept aux views in pick order (a dropped aux view leaves a gap in the numbers).
      cameraIdsInOrder: ids.slice(0, 6).every((id, i) => id === `core-${i}`) && auxNumbers.every((number, i) => i === 0 || number > auxNumbers[i - 1]!),
      layout: captured.value.atlas.layout,
      coreScaleRatios: captured.value.atlas.squarePx.slice(0, 6).map((side, i) => Math.round((side / Math.floor(DEFAULT_LAYOUT_POLICY.coreWeights[i]! * atlasPx)) * 1000) / 1000),
      droppedAuxCount: captured.value.atlas.droppedAuxIds.length,
      tileEdgeModelPixels,
      tilesWithModel,
      tileModelFractions,
      nonBackgroundOutsideTiles,
      nonGreyPixels,
      backgroundPixel: Array.from(pixels.slice(0, 4)), // pixel (0, 0) lies in the gap of the Front tile
      minAlpha,
      coreTilePx: captured.value.atlas.squarePx.slice(0, 6),
    };
  } finally {
    renderer.dispose();
  }
}

export interface BlendSphereRequest {
  azimuthDeg: number;
  tileColours: number[][]; // 0-255 RGB per core layer, in layer order
  layerValues?: Record<number, number>;
  auxColour?: number[]; // sRGB 0-255 of one aux view (weight 0.01) standing in for the aux base; none by default
  taperWidthPx?: number; // overrides the edge taper width (R13); a tiny value switches the taper off so only cos remains
}

export interface BlendSphereSummary {
  ok: boolean;
  errorCode?: string;
  pixel?: number[]; // sRGB 0-255 at the sphere point that faces the viewer
  layerValues?: number[];
  sharpness?: number;
  cutoffDegrees?: number;
}

// R13, R19-R21: a unit sphere textured from solid-colour tiles, viewed straight at one surface point.
async function blendSphere(request: BlendSphereRequest): Promise<BlendSphereSummary> {
  const model = createSphereModel();
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const captured = await captureAtlas(renderer, model, chosen.value, 2048);
    if (!captured.ok) return { ok: false, errorCode: captured.error.code };
    const returned = await createSolidTileImage(2048, captured.value.cameras, request.tileColours);
    const core = await buildCoreResources(renderer, model.geometry, captured.value.cameras, await imageSourceOfBlob(returned), [captured.value.atlas], new AllocationLedger());
    if (!core.ok) return { ok: false, errorCode: core.error.code };
    const auxTexture = createConstantAuxTexture(request.auxColour);
    const material = createLiveBlendMaterial(core.value, auxTexture);
    material.uniforms.uUnlit!.value = 1;
    if (request.taperWidthPx !== undefined) material.uniforms.uTaper!.value = request.taperWidthPx;
    for (const [layer, value] of Object.entries(request.layerValues ?? {})) setLayerValue(material, Number(layer), value);

    const azimuth = (request.azimuthDeg * Math.PI) / 180;
    const camera = new OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 10);
    camera.position.set(Math.sin(azimuth) * 5, 0, Math.cos(azimuth) * 5);
    camera.lookAt(0, 0, 0);
    camera.updateMatrixWorld(true);
    const target = new WebGLRenderTarget(33, 33, { colorSpace: SRGBColorSpace, depthBuffer: true, generateMipmaps: false });
    const scene = new Scene();
    scene.add(new Mesh(model.geometry, material));
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, camera);
    const pixels = new Uint8Array(33 * 33 * 4);
    renderer.readRenderTargetPixels(target, 0, 0, 33, 33, pixels);
    const centre = (16 * 33 + 16) * 4;
    const summary: BlendSphereSummary = {
      ok: true,
      pixel: [pixels[centre]!, pixels[centre + 1]!, pixels[centre + 2]!],
      layerValues: Array.from(material.uniforms.uLayerValue!.value as number[]),
      sharpness: material.uniforms.uSharp!.value as number,
      cutoffDegrees: (Math.acos(material.uniforms.uCutCos!.value as number) * 180) / Math.PI,
    };
    renderer.setRenderTarget(null);
    target.dispose();
    material.dispose();
    auxTexture.dispose();
    core.value.dispose();
    return summary;
  } finally {
    renderer.dispose();
  }
}

// R40: runs the GLSL edge multiplier on the GPU for each (v, r) pair, beside the CPU function.
async function edgeProfileOnGpu(samples: [number, number][], rmax: number): Promise<{ gpu: number[]; cpu: number[] }> {
  const gpu = await runScalarShader(
    `uniform float uV; uniform float uR; uniform float uRmax;
${edgeMultiplierGlsl}
void main() { gl_FragColor = vec4(edgeMultiplier(uV, uR, uRmax), 0.0, 0.0, 1.0); }`,
    { uRmax: rmax },
    samples.map(([v, r]) => ({ uV: v, uR: r })),
  );
  return { gpu, cpu: samples.map(([v, r]) => edgeProfile(v, r, rmax)) };
}

// R13: runs the GLSL edge taper from layerProjection.glsl on the GPU for each reach, beside the CPU function.
async function edgeTaperOnGpu(reaches: number[], width: number): Promise<{ gpu: number[]; cpu: number[] }> {
  const gpu = await runScalarShader(
    `uniform float uR;
${LAYER_PROJECTION_GLSL}
void main() { gl_FragColor = vec4(edgeTaper(uR), 0.0, 0.0, 1.0); }`,
    { uTaper: width },
    reaches.map((r) => ({ uR: r })),
  );
  return { gpu, cpu: reaches.map((r) => edgeTaper(r, width)) };
}

// Renders a fragment shader once per set of per-sample uniforms into a float pixel and returns its red channel.
async function runScalarShader(
  fragmentShader: string,
  fixedUniforms: Record<string, number>,
  samples: Record<string, number>[],
): Promise<number[]> {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const uniforms: Record<string, { value: number }> = {};
    for (const [name, value] of Object.entries(fixedUniforms)) uniforms[name] = { value };
    for (const name of Object.keys(samples[0] ?? {})) uniforms[name] = { value: 0 };
    const material = new ShaderMaterial({
      uniforms,
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
    });
    const scene = new Scene();
    scene.add(new Mesh(new PlaneGeometry(2, 2), material));
    const target = new WebGLRenderTarget(1, 1, { type: FloatType, format: RGBAFormat, depthBuffer: false });
    const results: number[] = [];
    renderer.setRenderTarget(target);
    for (const sample of samples) {
      for (const [name, value] of Object.entries(sample)) uniforms[name]!.value = value;
      renderer.render(scene, new Camera());
      const pixel = new Float32Array(4);
      renderer.readRenderTargetPixels(target, 0, 0, 1, 1, pixel);
      results.push(pixel[0]!);
    }
    renderer.setRenderTarget(null);
    target.dispose();
    material.dispose();
    return results;
  } finally {
    renderer.dispose();
  }
}

export interface VisibilitySummary {
  ok: boolean;
  errorCode?: string;
  depthTestPct?: number;
  withReachPct?: number;
  triangleIdPct?: number;
  mapSizePx?: number;
  ledger?: Record<string, number>;
}

// R14, R15, R44: texel visibility from the depth test against exact triangle-id visibility (UV-area weighted, no angle cutoff).
async function measureVisibility(fileName: string): Promise<VisibilitySummary> {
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
    const candidates = buildCandidates(model.bounds, false).slice(0, 6);
    const ids = renderTriangleIds(renderer, model.geometry, candidates, 1536);
    if (!ids.ok) return { ok: false, errorCode: ids.error.code };
    const faces = computeFaceAreasAndNormals(model.geometry);
    const uv = model.geometry.getAttribute('uv');
    const index = model.geometry.index!;
    let uvTotal = 0;
    let uvSeen = 0;
    for (let face = 0; face < faces.count; face += 1) {
      const a = index.getX(face * 3);
      const b = index.getX(face * 3 + 1);
      const c = index.getX(face * 3 + 2);
      const area = Math.abs((uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a)) - (uv.getX(c) - uv.getX(a)) * (uv.getY(b) - uv.getY(a))) / 2;
      uvTotal += area;
      if (ids.value.some((render) => render.visible[face] === 1)) uvSeen += area;
    }

    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const captured = await captureAtlas(renderer, model, chosen.value, 2048);
    if (!captured.ok) return { ok: false, errorCode: captured.error.code };
    const ledger = new AllocationLedger();
    const core = await buildCoreResources(renderer, model.geometry, captured.value.cameras, await imageSourceOfBlob(captured.value.png), [captured.value.atlas], ledger);
    if (!core.ok) return { ok: false, errorCode: core.error.code };
    const summary: VisibilitySummary = {
      ok: true,
      depthTestPct: measureTexelVisibility(renderer, model.geometry, core.value, false),
      withReachPct: measureTexelVisibility(renderer, model.geometry, core.value, true),
      triangleIdPct: (100 * uvSeen) / uvTotal,
      mapSizePx: core.value.mapSizePx,
      ledger: Object.fromEntries(ledger.entries().map((entry) => [entry.name, entry.bytes])),
    };
    core.value.dispose();
    return summary;
  } finally {
    renderer.dispose();
  }
}

declare global {
  interface Window {
    harness: {
      blendSphere: typeof blendSphere;
      edgeProfileOnGpu: typeof edgeProfileOnGpu;
      edgeTaperOnGpu: typeof edgeTaperOnGpu;
      measureVisibility: typeof measureVisibility;
      captureFixture: typeof captureFixture;
      captureFillFixture: typeof captureFillFixture;
      subWindowFixture: typeof subWindowFixture;
      exportAtlasFixture: typeof exportAtlasFixture;
      bakeMaterialBalls: typeof bakeMaterialBalls;
      snapshotLookFixture: typeof snapshotLookFixture;
      bakeSavedImage: typeof bakeSavedImage;
      makeProbePictures: typeof makeProbePictures;
      runEnhanceProbe: typeof runEnhanceProbe;
      runImageProbe: typeof runImageProbe;
      runTrimExperiment: typeof runTrimExperiment;
      runScaleUpExperiment: typeof runScaleUpExperiment;
      runFillExperiment: typeof runFillExperiment;
      runFillRoundTrip: typeof runFillRoundTrip;
      chooseCamerasFixture: typeof chooseCamerasFixture;
      silhouetteFitFixture: typeof silhouetteFitFixture;
      probeGpu: () => GpuProbe;
      checkRealRendererSupport: () => GpuSupport;
      unwrapFixture: typeof unwrapFixture;
      selectFixture: typeof selectFixture;
      accumulateAuxFixture: typeof accumulateAuxFixture;
      compareDepthStorage: typeof compareDepthStorage;
      compareOutlineRender: typeof compareOutlineRender;
      bakeFixture: typeof bakeFixture;
      bakeStartFixture: typeof bakeStartFixture;
      liveTextureReplaceFixture: typeof liveTextureReplaceFixture;
      liveTexturePatchFixture: typeof liveTexturePatchFixture;
      compareBakeToPreview: typeof compareBakeToPreview;
      coverageFixture: typeof coverageFixture;
      dilateFixture: typeof dilateFixture;
      overlapFixture: typeof overlapFixture;
      brushScript: typeof brushScript;
      brushBench: typeof brushBench;
      brushUndoFixture: typeof brushUndoFixture;
      brushBlendFixture: typeof brushBlendFixture;
      brushBakeFixture: typeof brushBakeFixture;
      paintedThenRemovedFixture: typeof paintedThenRemovedFixture;
      multiImageSessionFixture: typeof multiImageSessionFixture;
      runLiveCustomPreset: typeof runLiveCustomPreset;
      runLiveMasks: typeof runLiveMasks;
      runLiveMasksProject: typeof runLiveMasksProject;
      runLiveNormal: typeof runLiveNormal;
      runLiveHeight: typeof runLiveHeight;
      runLiveGeneration: typeof runLiveGeneration;
      captureSheetFixture: typeof captureSheetFixture;
      sessionLifecycleFixture: typeof sessionLifecycleFixture;
      sessionEditFixture: typeof sessionEditFixture;
      sessionContextLossFixture: typeof sessionContextLossFixture;
      sessionCacheFixture: typeof sessionCacheFixture;
      sessionExportFixture: typeof sessionExportFixture;
      sessionMemoryFixture: typeof sessionMemoryFixture;
      sessionPresetFixture: typeof sessionPresetFixture;
      sessionResetUndoFixture: typeof sessionResetUndoFixture;
      sessionRobustnessFixture: typeof sessionRobustnessFixture;
      sessionStrokeRollbackFixture: typeof sessionStrokeRollbackFixture;
      sessionVramFixture: typeof sessionVramFixture;
      reliefDepthFixture: typeof reliefDepthFixture;
      reliefMappingFixture: typeof reliefMappingFixture;
      layerCoverageFixture: typeof layerCoverageFixture;
      layerCoverageRebuildFixture: typeof layerCoverageRebuildFixture;
      layerWeightPreviewFixture: typeof layerWeightPreviewFixture;
      geometryFixture: typeof geometryFixture;
      filterFixture: typeof filterFixture;
      paintSpikeFixture: typeof paintSpikeFixture;
      paintStampsFixture: typeof paintStampsFixture;
      tileJournalFixture: typeof tileJournalFixture;
      paintSessionFixture: typeof paintSessionFixture;
      clonePlacementFixture: typeof clonePlacementFixture;
      cloneLayerFixture: typeof cloneLayerFixture;
      cloneEngineFixture: typeof cloneEngineFixture;
      deriveFixture: typeof deriveFixture;
      previewPixelsFixture: typeof previewPixelsFixture;
    };
  }
}

window.harness = {
  probeGpu,
  checkRealRendererSupport,
  unwrapFixture,
  selectFixture,
  chooseCamerasFixture,
  silhouetteFitFixture,
  captureFixture,
  captureFillFixture,
  subWindowFixture,
  exportAtlasFixture,
  bakeMaterialBalls,
  snapshotLookFixture,
  bakeSavedImage,
  makeProbePictures,
  runEnhanceProbe,
  runImageProbe,
  runTrimExperiment,
  runScaleUpExperiment,
  runFillExperiment,
  runFillRoundTrip,
  blendSphere,
  edgeProfileOnGpu,
  edgeTaperOnGpu,
  measureVisibility,
  accumulateAuxFixture,
  compareDepthStorage,
  compareOutlineRender,
  bakeFixture,
  bakeStartFixture,
  liveTextureReplaceFixture,
  liveTexturePatchFixture,
  compareBakeToPreview,
  coverageFixture,
  dilateFixture,
  overlapFixture,
  brushScript,
  brushBench,
  brushUndoFixture,
  brushBlendFixture,
  brushBakeFixture,
  paintedThenRemovedFixture,
  multiImageSessionFixture,
  runLiveCustomPreset,
  runLiveMasks,
  runLiveMasksProject,
  runLiveNormal,
  runLiveHeight,
  runLiveGeneration,
  captureSheetFixture,
  sessionLifecycleFixture,
  sessionEditFixture,
  sessionContextLossFixture,
  sessionCacheFixture,
  sessionExportFixture,
  sessionMemoryFixture,
  sessionPresetFixture,
  sessionResetUndoFixture,
  sessionRobustnessFixture,
  sessionStrokeRollbackFixture,
  reliefDepthFixture,
  reliefMappingFixture,
  layerCoverageFixture,
  layerCoverageRebuildFixture,
layerWeightPreviewFixture,
  sessionVramFixture,
  geometryFixture,
  filterFixture,
  paintSpikeFixture,
  paintStampsFixture,
  tileJournalFixture,
  paintSessionFixture,
  clonePlacementFixture,
  cloneLayerFixture,
  cloneEngineFixture,
  deriveFixture,
  previewPixelsFixture,
};

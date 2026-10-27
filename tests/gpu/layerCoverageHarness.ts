import { Color, DoubleSide, Mesh, MeshBasicMaterial, NearestFilter, NoBlending, RGBAFormat, Scene, UnsignedByteType, WebGLRenderTarget, type Material, type WebGLRenderer } from 'three';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import { orthographicCameraFromRecord } from '../../src/projection/engine/rig/orthographicCameraFromRecord';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';
import { prepareInputs } from './sessionHarness';

const VIEW_PX = 128;

export interface LayerCoverageSummary {
  errorCode?: string;
  silhouettePx: number; // pixels of the model seen from layer 0's camera
  whitePx: number; // of those, pixels the coverage material shows white
  centreWhite: boolean; // the point layer 0 looks at head on
  limbBlackPx: number; // silhouette pixels that are black (surface seen at a grazing angle, past the facing cutoff)
  whiteOutsideSilhouettePx: number; // must be 0
  onlyBlackOrWhite: boolean; // fixed brightness: no grey anywhere
  sameAfterValueChange: boolean; // layer values 0.1 and 0.9 give the same image
  otherLayerDiffers: boolean; // layer 1's coverage seen from camera 0 is not layer 0's
  sameMaterialTwice: boolean; // owned by the session, one per layer
  badLayerCode?: string;
  afterDisposeCode?: string;
  memoryUnchangedMiB: boolean; // asking for the material adds nothing to the ledger
}

function renderRed(renderer: WebGLRenderer, model: LoadedModel, camera: RigCameraRecord, material: Material): Uint8Array {
  const target = new WebGLRenderTarget(VIEW_PX, VIEW_PX, { format: RGBAFormat, type: UnsignedByteType, depthBuffer: true, minFilter: NearestFilter, magFilter: NearestFilter });
  const scene = new Scene();
  scene.add(new Mesh(model.geometry, material));
  const previousTarget = renderer.getRenderTarget();
  const previousClear = renderer.getClearColor(new Color());
  const previousAlpha = renderer.getClearAlpha();
  renderer.setRenderTarget(target);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  const blending = material.blending;
  material.blending = NoBlending; // the tint is translucent in the viewport; here its raw colour shows where it covers
  renderer.render(scene, orthographicCameraFromRecord(camera));
  material.blending = blending;
  const pixels = new Uint8Array(VIEW_PX * VIEW_PX * 4);
  renderer.readRenderTargetPixels(target, 0, 0, VIEW_PX, VIEW_PX, pixels);
  renderer.setRenderTarget(previousTarget);
  renderer.setClearColor(previousClear, previousAlpha);
  target.dispose();
  return pixels;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

export interface LayerCoverageRebuildSummary {
  errorCode?: string;
  whiteBefore: number;
  whiteAfter: number;
  sameImageAfterRebuild: boolean;
  sameMaterialAfterRebuild: boolean;
}

// Mode R16: a material asked for before a context loss still shows the same coverage after rebuild().
export async function layerCoverageRebuildFixture(): Promise<LayerCoverageRebuildSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as LayerCoverageRebuildSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as LayerCoverageRebuildSummary;
  const session = opened.value;
  const camera = inputs.set.cameras[0]!;
  const first = session.layerCoverageMaterial(0);
  if (!first.ok) return { errorCode: first.error.code } as LayerCoverageRebuildSummary;
  const before = renderRed(inputs.renderer, inputs.model, camera, first.value);

  const canvas = inputs.renderer.domElement;
  const lost = new Promise<void>((resolve) => canvas.addEventListener('webglcontextlost', () => resolve(), { once: true }));
  const restored = new Promise<void>((resolve) => canvas.addEventListener('webglcontextrestored', () => resolve(), { once: true }));
  const extension = inputs.renderer.getContext().getExtension('WEBGL_lose_context')!;
  extension.loseContext();
  await lost;
  await new Promise<void>((resolve) => setTimeout(resolve, 0)); // the browser allows a restore only after the lost event has finished dispatching
  extension.restoreContext();
  await restored;
  const rebuilt = await session.rebuild();
  if (!rebuilt.ok) return { errorCode: rebuilt.error.code } as LayerCoverageRebuildSummary;

  const again = session.layerCoverageMaterial(0);
  const after = renderRed(inputs.renderer, inputs.model, camera, first.value);
  const whiteOf = (pixels: Uint8Array): number => pixels.reduce((sum, value, i) => (i % 4 === 0 && value === 255 ? sum + 1 : sum), 0);
  const summary = {
    whiteBefore: whiteOf(before),
    whiteAfter: whiteOf(after),
    sameImageAfterRebuild: sameBytes(before, after),
    sameMaterialAfterRebuild: again.ok && again.value === first.value,
  };
  session.dispose();
  inputs.close();
  return summary;
}

// Mode R16 / engine T13: the material that flashes one layer's coverage.
export async function layerCoverageFixture(): Promise<LayerCoverageSummary> {
  const inputs = await prepareInputs();
  if ('errorCode' in inputs) return { errorCode: inputs.errorCode } as LayerCoverageSummary;
  const opened = await inputs.open();
  if (!opened.ok) return { errorCode: opened.error.code } as LayerCoverageSummary;
  const session = opened.value;
  const cameras = inputs.set.cameras;
  const memoryBefore = session.getSnapshot().memoryMiB;

  const first = session.layerCoverageMaterial(0);
  const second = session.layerCoverageMaterial(0);
  const other = session.layerCoverageMaterial(1);
  const bad = session.layerCoverageMaterial(6);
  if (!first.ok || !second.ok || !other.ok) return { errorCode: 'no-material' } as LayerCoverageSummary;
  const memoryUnchangedMiB = session.getSnapshot().memoryMiB === memoryBefore;

  const shape = renderRed(inputs.renderer, inputs.model, cameras[0]!, new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide }));
  const coverageLow = (() => {
    session.setLayerActive(0, true);
    session.applyLayerDrag({ op: 'add-remove', amount: -0.8 });
    return renderRed(inputs.renderer, inputs.model, cameras[0]!, first.value);
  })();
  const coverageHigh = (() => {
    session.applyLayerDrag({ op: 'add-remove', amount: 1 });
    return renderRed(inputs.renderer, inputs.model, cameras[0]!, first.value);
  })();
  const otherImage = renderRed(inputs.renderer, inputs.model, cameras[0]!, other.value);

  let silhouettePx = 0;
  let whitePx = 0;
  let limbBlackPx = 0;
  let whiteOutsideSilhouettePx = 0;
  let onlyBlackOrWhite = true;
  for (let p = 0; p < VIEW_PX * VIEW_PX; p += 1) {
    const inside = shape[p * 4 + 3]! > 0;
    const red = coverageHigh[p * 4]!;
    if (red !== 0 && red !== 255) onlyBlackOrWhite = false;
    if (inside) silhouettePx += 1;
    if (inside && red === 255) whitePx += 1;
    if (inside && red === 0) limbBlackPx += 1;
    if (!inside && red === 255) whiteOutsideSilhouettePx += 1;
  }
  const centre = ((VIEW_PX / 2) * VIEW_PX + VIEW_PX / 2) * 4;

  const afterBadLayer = bad.ok ? undefined : bad.error.code;
  session.dispose();
  const afterDispose = session.layerCoverageMaterial(0);
  inputs.close();
  return {
    silhouettePx,
    whitePx,
    centreWhite: coverageHigh[centre] === 255,
    limbBlackPx,
    whiteOutsideSilhouettePx,
    onlyBlackOrWhite,
    sameAfterValueChange: sameBytes(coverageLow, coverageHigh),
    otherLayerDiffers: !sameBytes(otherImage, coverageHigh),
    sameMaterialTwice: first.value === second.value,
    ...(afterBadLayer ? { badLayerCode: afterBadLayer } : {}),
    ...(afterDispose.ok ? {} : { afterDisposeCode: afterDispose.error.code }),
    memoryUnchangedMiB,
  };
}

import { Color, DoubleSide, Mesh, MeshBasicMaterial, NearestFilter, RGBAFormat, Scene, UnsignedByteType, WebGLRenderTarget, type Material, type WebGLRenderer } from 'three';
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
  renderer.render(scene, orthographicCameraFromRecord(camera));
  const pixels = new Uint8Array(VIEW_PX * VIEW_PX * 4);
  renderer.readRenderTargetPixels(target, 0, 0, VIEW_PX, VIEW_PX, pixels);
  renderer.setRenderTarget(previousTarget);
  renderer.setClearColor(previousClear, previousAlpha);
  target.dispose();
  return pixels;
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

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

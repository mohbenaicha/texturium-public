import { Color, Mesh, NearestFilter, NoBlending, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, WebGLRenderTarget, type BufferGeometry, type WebGLRenderer } from 'three';
import type { AllocationLedger } from '../budget/allocationLedger';
import { engineFailure, type Result } from '../errors';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import type { RigCameraRecord } from '../rig/rigTypes';

const LEDGER_NAME = 'weight preview (transient)';

// R54: the live blend's own shader with the WEIGHT_SHARE define, so the grey is made by the same weight terms as the colour. It shares
// the live material's uniform objects (layer values, maps, brush), so it always reads what the live material reads, also after a
// rebuild (which replaces the values inside those objects). It owns no texture; the caller disposes it with the session.
export function createWeightShareMaterial(live: ShaderMaterial): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: live.vertexShader,
    fragmentShader: live.fragmentShader,
    defines: { ...live.defines, WEIGHT_SHARE: 1 }, // keeps HARD_BLEND, so a mask set's preview draws the ownership map (mask-mode R8)
    uniforms: { ...live.uniforms, uShareLayer: { value: 0 } },
    blending: NoBlending,
  });
}

// R54: draws the model from one layer's camera (its full square frustum) with the share material and reads the grey back as a
// square ImageBitmap, row 0 at the top like the layer's picture. The target exists only inside this call.
export async function renderLayerWeightShare(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  material: ShaderMaterial,
  camera: RigCameraRecord,
  layer: number,
  sizePx: number,
  ledger: AllocationLedger,
): Promise<Result<ImageBitmap>> {
  if (renderer.getContext().isContextLost()) return engineFailure('context-lost', 'The graphics context was lost.');
  const target = new WebGLRenderTarget(sizePx, sizePx, { format: RGBAFormat, type: UnsignedByteType, depthBuffer: true, generateMipmaps: false, minFilter: NearestFilter, magFilter: NearestFilter });
  ledger.track(LEDGER_NAME, { width: sizePx, height: sizePx, format: 'RGBA8' });
  const scene = new Scene();
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  scene.add(mesh);
  const previousTarget = renderer.getRenderTarget();
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const pixels = new Uint8Array(sizePx * sizePx * 4);
  try {
    material.uniforms.uShareLayer!.value = layer;
    renderer.setRenderTarget(target);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene, orthographicCameraFromRecord(camera));
    renderer.readRenderTargetPixels(target, 0, 0, sizePx, sizePx, pixels);
  } catch (error) {
    return engineFailure('internal', 'The weight preview could not be drawn.', error);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    ledger.untrack(LEDGER_NAME);
  }
  const image = new Uint8ClampedArray(sizePx * sizePx * 4);
  const rowBytes = sizePx * 4;
  for (let row = 0; row < sizePx; row += 1) {
    image.set(pixels.subarray((sizePx - 1 - row) * rowBytes, (sizePx - row) * rowBytes), row * rowBytes);
  }
  try {
    return { ok: true, value: await createImageBitmap(new ImageData(image, sizePx, sizePx)) };
  } catch (error) {
    return engineFailure('internal', 'The weight preview image could not be created.', error);
  }
}

import { BufferGeometry, Color, DoubleSide, Mesh, MeshBasicMaterial, Scene, WebGLRenderTarget, type WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import { readSilhouetteBounds } from '../rig/readSilhouetteBounds';
import { ID_RENDER_SIZE_PX, type RigCameraRecord } from '../rig/rigTypes';
import type { FractionRect } from './layout/layoutTypes';

// R4: the silhouette bounds of the model in each camera's square frustum, as fractions of the square with the origin at the
// top-left. One flat render per camera; an empty silhouette is refused, naming the view.
export function measureTrimRects(renderer: WebGLRenderer, geometry: BufferGeometry, cameras: readonly RigCameraRecord[], hooks: ProgressHooks = {}): Result<FractionRect[]> {
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  const material = new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const scene = new Scene();
  scene.add(mesh);
  const size = ID_RENDER_SIZE_PX;
  const target = new WebGLRenderTarget(size, size, { depthBuffer: true, generateMipmaps: false });
  const pixels = new Uint8Array(size * size * 4);

  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const rects: FractionRect[] = [];
  let failure: Result<FractionRect[]> | null = null;
  try {
    renderer.autoClear = false;
    for (let index = 0; index < cameras.length && !failure; index += 1) {
      if (hooks.signal?.aborted) {
        failure = { ok: false, error: { code: 'aborted', message: 'Capture was cancelled.' } };
        break;
      }
      renderer.setRenderTarget(target);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, orthographicCameraFromRecord(cameras[index]!));
      renderer.readRenderTargetPixels(target, 0, 0, size, size, pixels);
      const bounds = readSilhouetteBounds(pixels, size);
      if (!bounds) {
        failure = { ok: false, error: { code: 'model-invalid', message: `The model is not visible from the view "${cameras[index]!.name}".` } };
        break;
      }
      // Read-back rows run from the bottom; the rectangle runs from the top.
      rects.push({ x: bounds.minX / size, y: (size - 1 - bounds.maxY) / size, w: (bounds.maxX - bounds.minX + 1) / size, h: (bounds.maxY - bounds.minY + 1) / size });
    }
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
  }
  return failure ?? { ok: true, value: rects };
}

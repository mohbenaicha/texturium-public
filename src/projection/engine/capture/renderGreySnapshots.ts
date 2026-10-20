import {
  AmbientLight,
  BufferGeometry,
  Color,
  DirectionalLight,
  Mesh,
  MeshLambertMaterial,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import type { RigCameraRecord } from '../rig/rigTypes';
import { SNAPSHOT_BACKGROUND } from './captureTypes';
import type { TilePlacement } from './layout/layoutTypes';

const MODEL_GREY = 0xb8b8b8;

// R10: untextured grey-shaded renders of the model, one per camera, drawn into their atlas tiles on a uniform background.
// Returns top-down RGBA bytes (alpha is always 255).
export function renderGreySnapshots(
  renderer: WebGLRenderer,
  geometry: BufferGeometry,
  cameras: RigCameraRecord[],
  placements: TilePlacement[],
  atlasPx: number,
  hooks: ProgressHooks = {},
): Result<Uint8ClampedArray> {
  if (renderer.getContext().isContextLost()) {
    return { ok: false, error: { code: 'context-lost', message: 'The graphics context was lost.' } };
  }
  const material = new MeshLambertMaterial({ color: MODEL_GREY });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const light = new DirectionalLight(0xffffff, 2.4);
  const scene = new Scene();
  scene.add(mesh, light, light.target, new AmbientLight(0xffffff, 0.9));
  const target = new WebGLRenderTarget(atlasPx, atlasPx, { depthBuffer: true, generateMipmaps: false, colorSpace: SRGBColorSpace });

  const previousTarget = renderer.getRenderTarget();
  const previousAutoClear = renderer.autoClear;
  const previousClearColor = renderer.getClearColor(new Color());
  const previousClearAlpha = renderer.getClearAlpha();
  const bottomUp = new Uint8Array(atlasPx * atlasPx * 4);
  let aborted = false;
  try {
    renderer.autoClear = false;
    renderer.setRenderTarget(target);
    target.scissorTest = false;
    target.viewport.set(0, 0, atlasPx, atlasPx);
    renderer.setClearColor(SNAPSHOT_BACKGROUND, 1);
    renderer.clear();
    target.scissorTest = true;
    for (let position = 0; position < placements.length; position += 1) {
      if (hooks.signal?.aborted) {
        aborted = true;
        break;
      }
      const placement = placements[position]!;
      const record = cameras[placement.cameraIndex]!;
      const { x, y, w, h } = placement.content;
      target.viewport.set(x, atlasPx - y - h, w, h);
      target.scissor.copy(target.viewport);
      renderer.setRenderTarget(target); // three reads the target's viewport and scissor only when the target is set
      light.position.fromArray(record.position);
      light.target.position.copy(new Vector3().fromArray(record.target));
      renderer.render(scene, orthographicCameraFromRecord(record, placement.window));
      hooks.onProgress?.({ phase: 'Rendering snapshots', fraction: (position + 1) / placements.length });
    }
    if (!aborted) renderer.readRenderTargetPixels(target, 0, 0, atlasPx, atlasPx, bottomUp);
  } finally {
    renderer.setRenderTarget(previousTarget);
    renderer.autoClear = previousAutoClear;
    renderer.setClearColor(previousClearColor, previousClearAlpha);
    target.dispose();
    material.dispose();
  }
  if (aborted) return { ok: false, error: { code: 'aborted', message: 'Capture was cancelled.' } };
  return { ok: true, value: flipRows(bottomUp, atlasPx) };
}

// WebGL reads rows from the bottom; images are stored from the top.
function flipRows(bottomUp: Uint8Array, atlasPx: number): Uint8ClampedArray {
  const rowBytes = atlasPx * 4;
  const topDown = new Uint8ClampedArray(bottomUp.length);
  for (let row = 0; row < atlasPx; row += 1) {
    topDown.set(bottomUp.subarray((atlasPx - 1 - row) * rowBytes, (atlasPx - row) * rowBytes), row * rowBytes);
  }
  return topDown;
}

import type { WebGLRenderer } from 'three';
import { engineFailure, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { SnapshotOptions } from './captureTypes';
import { drawTileBorders } from './drawTileBorders';
import { encodePng } from './encodePng';
import type { PixelRect, TilePlacement } from './layout/layoutTypes';
import { renderGreySnapshots } from './renderGreySnapshots';

const FULL_SQUARE = { x: 0, y: 0, w: 1, h: 1 };

export interface CameraSnapshot {
  cameraId: string;
  png: Blob;
}

// Custom generation R3: one small square snapshot per camera (the whole square frustum, same render and border options as a sheet) for the
// setup overlay's row. All are drawn in one pass side by side and then cut apart.
export async function captureSnapshots(
  renderer: WebGLRenderer,
  model: LoadedModel,
  cameras: RigCameraRecord[],
  sidePx: number,
  hooks: ProgressHooks = {},
  options: SnapshotOptions = {},
): Promise<Result<CameraSnapshot[]>> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;
  const canvas = { width: sidePx * cameras.length, height: sidePx };
  if (!Number.isInteger(sidePx) || sidePx < 1 || canvas.width > renderer.capabilities.maxTextureSize) {
    return engineFailure('atlas-size-unsupported', `A snapshot side of ${sidePx} pixels is not possible for ${cameras.length} views.`);
  }
  const cells: PixelRect[] = cameras.map((_, index) => ({ x: index * sidePx, y: 0, w: sidePx, h: sidePx }));
  const placements: TilePlacement[] = cells.map((content, cameraIndex) => ({
    cameraIndex,
    content,
    cropRect: { x: content.x / canvas.width, y: 0, w: sidePx / canvas.width, h: 1 },
    trimRect: FULL_SQUARE,
    window: FULL_SQUARE,
    squarePx: sidePx,
  }));
  const pixels = renderGreySnapshots(renderer, model.geometry, cameras, placements, canvas, hooks, options);
  if (!pixels.ok) return pixels;
  const snapshots: CameraSnapshot[] = [];
  try {
    for (const [index, camera] of cameras.entries()) {
      const cell = new Uint8ClampedArray(sidePx * sidePx * 4);
      for (let row = 0; row < sidePx; row += 1) {
        const from = (row * canvas.width + index * sidePx) * 4;
        cell.set(pixels.value.subarray(from, from + sidePx * 4), row * sidePx * 4);
      }
      if (options.tileBorder === true) drawTileBorders(cell, sidePx, [{ x: 1, y: 1, w: sidePx - 2, h: sidePx - 2 }]);
      snapshots.push({ cameraId: camera.id, png: await encodePng(cell, sidePx) });
    }
  } catch (error) {
    return engineFailure('internal', 'A snapshot could not be encoded.', error);
  }
  return { ok: true, value: snapshots };
}

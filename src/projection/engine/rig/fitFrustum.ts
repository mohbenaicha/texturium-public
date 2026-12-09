import type { CandidateCamera, PixelBounds } from './rigTypes';

const SILHOUETTE_MARGIN = 1.04;

// R4: tightens a square orthographic frustum around the silhouette seen in a sizePx x sizePx render.
// The camera slides in its image plane only, so the view direction and near/far are unchanged.
export function fitFrustumToPixelBounds(camera: CandidateCamera, bounds: PixelBounds, sizePx: number): CandidateCamera {
  const toWorld = (pixel: number): number => ((pixel / sizePx) * 2 - 1) * camera.half;
  const x0 = toWorld(bounds.minX);
  const x1 = toWorld(bounds.maxX + 1);
  const y0 = toWorld(bounds.minY);
  const y1 = toWorld(bounds.maxY + 1);
  // custom-cameras R10: a framed view never shows more than its own square.
  const limit = camera.framed ? camera.half : Infinity;
  // bas-relief R4: sliding a relief camera would move its convergence point, so only the half changes.
  if (camera.relief) return { ...camera, half: Math.min(limit, Math.max(Math.abs(x0), Math.abs(x1), Math.abs(y0), Math.abs(y1)) * SILHOUETTE_MARGIN) };
  const half = Math.min(limit, (Math.max(x1 - x0, y1 - y0) / 2) * SILHOUETTE_MARGIN);
  const room = limit - half; // how far the centre may move with the square still inside the framed one
  const withinRoom = (offset: number): number => Math.min(room, Math.max(-room, offset));
  const shift = camera.right.clone().multiplyScalar(withinRoom((x0 + x1) / 2)).addScaledVector(camera.up, withinRoom((y0 + y1) / 2));
  return {
    ...camera,
    position: camera.position.clone().add(shift),
    target: camera.target.clone().add(shift),
    direction: camera.direction.clone(),
    right: camera.right.clone(),
    up: camera.up.clone(),
    half,
  };
}

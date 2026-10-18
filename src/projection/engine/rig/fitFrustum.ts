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
  const shift = camera.right.clone().multiplyScalar((x0 + x1) / 2).addScaledVector(camera.up, (y0 + y1) / 2);
  return {
    ...camera,
    position: camera.position.clone().add(shift),
    target: camera.target.clone().add(shift),
    direction: camera.direction.clone(),
    right: camera.right.clone(),
    up: camera.up.clone(),
    half: (Math.max(x1 - x0, y1 - y0) / 2) * SILHOUETTE_MARGIN,
  };
}

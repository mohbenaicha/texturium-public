import { computeDistanceTransform } from './computeDistanceTransform';
import { BACKGROUND_DEPTH } from './reprojectParams';

const REACH_STORAGE_CAP = 255;

// R15, R44: the reach map of one layer from its normalised depth map (size x size, background at or above 0.9999).
// Every value is the distance in pixels to the nearest background pixel, at least 1 and capped at 255. Nothing is
// invalid: a background pixel, a depth edge or a pixel next to the silhouette keeps a reach of at least 1, so the
// blend only fades the weight there (the R13 taper) and never drops the texel.
export function computeReachMap(depth: Float32Array, size: number): Uint8Array {
  const model = new Uint8Array(size * size);
  for (let i = 0; i < model.length; i += 1) model[i] = depth[i]! >= BACKGROUND_DEPTH ? 0 : 1;
  const distance = computeDistanceTransform(model, size, size);
  const reach = new Uint8Array(size * size);
  for (let i = 0; i < reach.length; i += 1) {
    reach[i] = Math.min(REACH_STORAGE_CAP, Math.max(1, Math.round(distance[i]!)));
  }
  return reach;
}

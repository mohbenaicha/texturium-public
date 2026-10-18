import { computeDistanceTransform } from './computeDistanceTransform';
import { BACKGROUND_DEPTH, EDGE_THRESHOLD } from './reprojectParams';

const REACH_STORAGE_CAP = 255;

// R15: Hunyuan's 4 px shrink at a 2048 map, scaled to the map size.
export function computeEdgeShrinkRadius(mapSizePx: number): number {
  return Math.max(1, Math.round((4 * mapSizePx) / 2048));
}

// Background pixels and pixels on a depth edge (Sobel on depth * 255, no hysteresis). 1 = invalid.
function markBackgroundAndEdges(depth: Float32Array, size: number): Uint8Array {
  const at = (x: number, y: number): number =>
    depth[Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))]! * 255;
  const invalid = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (depth[y * size + x]! >= BACKGROUND_DEPTH) {
        invalid[y * size + x] = 1;
        continue;
      }
      const gx = at(x + 1, y - 1) + 2 * at(x + 1, y) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x - 1, y) + at(x - 1, y + 1));
      const gy = at(x - 1, y + 1) + 2 * at(x, y + 1) + at(x + 1, y + 1) - (at(x - 1, y - 1) + 2 * at(x, y - 1) + at(x + 1, y - 1));
      if (Math.abs(gx) + Math.abs(gy) >= EDGE_THRESHOLD) invalid[y * size + x] = 1;
    }
  }
  return invalid;
}

// Grows the invalid set by a square of the given radius (a separable maximum filter).
function growInvalid(invalid: Uint8Array, size: number, radius: number): Uint8Array {
  const horizontal = new Uint8Array(size * size);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      for (let k = Math.max(0, x - radius); k <= Math.min(size - 1, x + radius); k += 1) {
        if (invalid[y * size + k] === 1) {
          horizontal[y * size + x] = 1;
          break;
        }
      }
    }
  }
  const grown = new Uint8Array(size * size);
  for (let x = 0; x < size; x += 1) {
    for (let y = 0; y < size; y += 1) {
      for (let k = Math.max(0, y - radius); k <= Math.min(size - 1, y + radius); k += 1) {
        if (horizontal[k * size + x] === 1) {
          grown[y * size + x] = 1;
          break;
        }
      }
    }
  }
  return grown;
}

// R15, R44: the reach map of one layer from its normalised depth map (size x size, background at or above 0.9999).
// 0 = invalid (background, depth edge or the shrink band); any other value is the exact distance in pixels to the
// nearest invalid pixel, at least 1 and capped at 255.
export function computeReachMap(depth: Float32Array, size: number): Uint8Array {
  const invalid = growInvalid(markBackgroundAndEdges(depth, size), size, computeEdgeShrinkRadius(size));
  const valid = invalid.map((flag) => 1 - flag);
  const distance = computeDistanceTransform(valid, size, size);
  const reach = new Uint8Array(size * size);
  for (let i = 0; i < reach.length; i += 1) {
    reach[i] = invalid[i] === 1 ? 0 : Math.min(REACH_STORAGE_CAP, Math.max(1, Math.round(distance[i]!)));
  }
  return reach;
}

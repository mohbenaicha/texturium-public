// Engine R10 outlines: which pixels of one tile are lines, from what the camera sees there. Pure.

export const NO_LINE = 0;
export const SILHOUETTE_LINE = 1;
export const CREASE_LINE = 2;

export interface TileSurface {
  width: number;
  height: number;
  normals: Float32Array; // three per pixel, unit length, in view space; rows from the top
  depths: Float32Array; // distance along the view direction; 0 or less is background
  sharpEdges?: Uint8Array; // non-zero where a sharp mesh edge shows
}

const CREASE_COSINE = Math.cos((35 * Math.PI) / 180);
const CROWD_RADIUS = 2;
const CROWD_LIMIT = 14;
const NEIGHBOURS = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
] as const;

export function findOutlinePixels(surface: TileSurface, depthStep: number): Uint8Array {
  const { width, height, depths } = surface;
  const found = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (depths[y * width + x]! > 0) found[y * width + x] = classifyPixel(surface, depthStep, x, y);
    }
  }
  return dropCrowdedCreases(found, width, height);
}

function classifyPixel({ width, height, normals, depths, sharpEdges }: TileSurface, depthStep: number, x: number, y: number): number {
  const here = y * width + x;
  const depth = depths[here]!;
  let line = sharpEdges?.[here] ? CREASE_LINE : NO_LINE;
  for (const [dx, dy] of NEIGHBOURS) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
    const there = ny * width + nx;
    const gap = depths[there]! - depth;
    if (depths[there]! <= 0) return SILHOUETTE_LINE;
    if (gap > depthStep) line = CREASE_LINE; // the nearer side of a jump carries the line
    // The normals are compared rightwards and downwards only, so a fold is one pixel wide.
    else if ((dx > 0 || dy > 0) && Math.abs(gap) <= depthStep) {
      const cosine = normals[here * 3]! * normals[there * 3]! + normals[here * 3 + 1]! * normals[there * 3 + 1]! + normals[here * 3 + 2]! * normals[there * 3 + 2]!;
      if (cosine < CREASE_COSINE) line = CREASE_LINE;
    }
  }
  return line;
}

// Overlapping surfaces would fill whole patches with creases: a crease in a mostly lined square is dropped.
function dropCrowdedCreases(found: Uint8Array, width: number, height: number): Uint8Array {
  const kept = found.slice();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (found[y * width + x] !== CREASE_LINE) continue;
      let lined = 0;
      for (let ny = Math.max(0, y - CROWD_RADIUS); ny <= Math.min(height - 1, y + CROWD_RADIUS); ny += 1) {
        for (let nx = Math.max(0, x - CROWD_RADIUS); nx <= Math.min(width - 1, x + CROWD_RADIUS); nx += 1) {
          if (found[ny * width + nx] !== NO_LINE) lined += 1;
        }
      }
      if (lined > CROWD_LIMIT) kept[y * width + x] = NO_LINE;
    }
  }
  return kept;
}

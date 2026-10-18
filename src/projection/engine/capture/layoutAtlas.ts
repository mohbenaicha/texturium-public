import type { Result } from '../errors';
import type { AtlasLayout, PixelSquare, TilePlacement } from './captureTypes';

// R49, all in fractions of the atlas side with the origin at the top-left: [x, y, side].
// Layer order: Front, Right, Back, Left, Top, Bottom.
const CORE_TILES: ReadonlyArray<readonly [number, number, number]> = [
  [0, 0, 0.54],
  [0.32, 0.54, 0.32],
  [0.54, 0, 0.43],
  [0, 0.54, 0.32],
  [0.64, 0.54, 0.22],
  [0.64, 0.76, 0.22],
];
// Leftover strips that hold aux tiles, in fill order: [x, y, width, height].
const AUX_STRIPS: ReadonlyArray<readonly [number, number, number, number]> = [
  [0.54, 0.43, 0.46, 0.11],
  [0.86, 0.54, 0.14, 0.46],
  [0, 0.86, 0.64, 0.14],
];
const LARGEST_AUX_SHARE = 0.14;
const SMALLEST_AUX_SHARE = 0.07;
const EPSILON = 1e-9;

interface PixelStrip {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Positions round up and sizes round down, so neighbouring tiles can never overlap by a pixel.
function toPixelSquare(x: number, y: number, side: number, atlasPx: number): PixelSquare {
  // `|| 0` turns the -0 that ceil gives just below zero into 0.
  return {
    x: Math.ceil(x * atlasPx - EPSILON) || 0,
    y: Math.ceil(y * atlasPx - EPSILON) || 0,
    size: Math.floor(side * atlasPx + EPSILON),
  };
}

// The strips in whole pixels: start rounded up and end rounded down, so they stay inside the leftover space.
function toPixelStrips(atlasPx: number): PixelStrip[] {
  return AUX_STRIPS.map(([x, y, width, height]) => {
    const left = Math.ceil(x * atlasPx - EPSILON) || 0;
    const top = Math.ceil(y * atlasPx - EPSILON) || 0;
    return {
      x: left,
      y: top,
      width: Math.floor((x + width) * atlasPx + EPSILON) - left,
      height: Math.floor((y + height) * atlasPx + EPSILON) - top,
    };
  });
}

function auxCapacity(sidePx: number, strips: PixelStrip[]): number {
  return strips.reduce((sum, strip) => sum + Math.floor(strip.width / sidePx) * Math.floor(strip.height / sidePx), 0);
}

function place(cameraIndex: number, tile: PixelSquare, gap: number, atlasPx: number): TilePlacement {
  const content = { x: tile.x + gap, y: tile.y + gap, size: tile.size - 2 * gap };
  return {
    cameraIndex,
    tile,
    content,
    cropRect: { x: content.x / atlasPx, y: content.y / atlasPx, w: content.size / atlasPx, h: content.size / atlasPx },
  };
}

// R9, R49: where each camera's square snapshot goes in an atlasPx x atlasPx atlas. The aux tiles are the largest whole-pixel
// square, at most 0.14 of the atlas side, that holds all of them in the leftover strips.
export function layoutAtlas(atlasPx: number, auxCount: number): Result<AtlasLayout> {
  const strips = toPixelStrips(atlasPx);
  const smallest = Math.floor(SMALLEST_AUX_SHARE * atlasPx + EPSILON);
  let sidePx = Math.floor(LARGEST_AUX_SHARE * atlasPx + EPSILON);
  while (sidePx > smallest && auxCapacity(sidePx, strips) < auxCount) sidePx -= 1;
  if (auxCapacity(sidePx, strips) < auxCount) {
    return { ok: false, error: { code: 'internal', message: `At most ${auxCapacity(smallest, strips)} auxiliary views fit in the atlas.` } };
  }

  const gap = Math.max(1, Math.round(atlasPx / 512));
  const tiles = CORE_TILES.map(([x, y, side], layer) => place(layer, toPixelSquare(x, y, side, atlasPx), gap, atlasPx));

  let placed = 0;
  for (const strip of strips) {
    const columns = Math.floor(strip.width / sidePx);
    const rows = Math.floor(strip.height / sidePx);
    for (let row = 0; row < rows && placed < auxCount; row += 1) {
      for (let column = 0; column < columns && placed < auxCount; column += 1) {
        const tile = { x: strip.x + column * sidePx, y: strip.y + row * sidePx, size: sidePx };
        tiles.push(place(6 + placed, tile, gap, atlasPx));
        placed += 1;
      }
    }
  }
  return { ok: true, value: { tiles, auxTilePx: auxCount === 0 ? 0 : sidePx } };
}

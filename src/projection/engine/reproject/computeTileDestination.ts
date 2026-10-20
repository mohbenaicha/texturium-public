import { computeTileRect } from '../capture/layout/computeScaleUp';
import type { FractionRect, PixelRect } from '../capture/layout/layoutTypes';

// R49: where a captured tile goes in a targetPx x targetPx square that stands for the camera's full square frustum: the trim
// rectangle on the camera's own squarePx grid, resampled by targetPx / squarePx. Everything outside it is padding. The edges are
// exact (not rounded to whole target pixels) so the tile lands where its pixels sit in the square.
export function computeTileDestination(trimRect: FractionRect, squarePx: number, targetPx: number): PixelRect {
  const tile = computeTileRect(trimRect, squarePx);
  const scale = targetPx / squarePx;
  return { x: tile.x * scale, y: tile.y * scale, w: tile.w * scale, h: tile.h * scale };
}

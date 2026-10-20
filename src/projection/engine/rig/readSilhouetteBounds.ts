import type { PixelBounds } from './rigTypes';

// R4: the pixel bounds (y up, as read back from a render target) of everything drawn in a square RGBA render whose background
// has zero alpha. Null when nothing was drawn.
export function readSilhouetteBounds(pixels: Uint8Array, sizePx: number): PixelBounds | null {
  const bounds: PixelBounds = { minX: sizePx, minY: sizePx, maxX: -1, maxY: -1 };
  for (let i = 0; i < sizePx * sizePx; i += 1) {
    if (pixels[i * 4 + 3] === 0) continue;
    const x = i % sizePx;
    const y = (i / sizePx) | 0;
    if (x < bounds.minX) bounds.minX = x;
    if (x > bounds.maxX) bounds.maxX = x;
    if (y < bounds.minY) bounds.minY = y;
    if (y > bounds.maxY) bounds.maxY = y;
  }
  return bounds.maxX < 0 ? null : bounds;
}

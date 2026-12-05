import type { PixelPicture } from '../uprightTypes';

/**
 * normal-map R21, normal-height-edit R1: the base height of a layout sheet. A texel owned by a drawn island (owner = island index + 1) keeps the returned height
 * at its own position, rounded to 8 bits; every other texel is 0. Result: grey RGBA, alpha 255.
 */
export function keepIslandHeight(sheetHeight: Float32Array, islandIds: readonly number[], owner: Uint16Array, side: number): PixelPicture {
  const kept = new Set(islandIds.map((index) => index + 1));
  const rgba = new Uint8ClampedArray(side * side * 4);
  for (let at = 0; at < side * side; at += 1) {
    const level = kept.has(owner[at]!) ? Math.round(Math.min(1, Math.max(0, sheetHeight[at]!)) * 255) : 0;
    const o = at * 4;
    rgba[o] = level;
    rgba[o + 1] = level;
    rgba[o + 2] = level;
    rgba[o + 3] = 255;
  }
  return { side, rgba };
}

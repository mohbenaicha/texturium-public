import { NONE_LABEL, classifyPixelsToPalette, majorityFilter, type PaletteEntry } from '../../materialMasks';

/**
 * Mask-mode R11: the labels of a masks bake. A texel the bake did not touch is NONE_LABEL whatever colour it holds. Every touched texel is an exact palette colour, so the
 * classification is an exact read; one 3 x 3 majority pass (window clamped at the border, own label winning a tie, NONE_LABEL texels casting no vote and never written)
 * then removes one-texel features. One byte per texel, size x size.
 */
export function labelsFromBake(pixels: Uint8ClampedArray, touched: Uint8Array, size: number, palette: ReadonlyArray<Pick<PaletteEntry, 'hex'>>): Uint8Array {
  const classified = classifyPixelsToPalette({ width: size, height: size, channels: 4, data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength) }, palette);
  for (let texel = 0; texel < classified.length; texel += 1) if (touched[texel] !== 1) classified[texel] = NONE_LABEL;
  return majorityFilter(classified, size, palette.length, 'clamp');
}

import { classifyPixelsToPalette, majorityFilter, type PaletteEntry } from '../../materialMasks';

/**
 * Mask-mode R11: the labels of a masks bake. Every texel of the bake is an exact palette colour, so the classification is an exact read; one 3 x 3 majority pass
 * (the window clamped at the border, a texel's own label winning a tie) then removes one-texel features, which is accepted. One byte per texel, size x size.
 */
export function labelsFromBake(pixels: Uint8ClampedArray, size: number, palette: ReadonlyArray<Pick<PaletteEntry, 'hex'>>): Uint8Array {
  const classified = classifyPixelsToPalette({ width: size, height: size, channels: 4, data: new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength) }, palette);
  return majorityFilter(classified, size, palette.length, 'clamp');
}

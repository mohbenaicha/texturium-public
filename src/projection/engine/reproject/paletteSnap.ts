import { classifyPixelsToPalette, NONE_LABEL, hexToRgb, type BackgroundKey } from '../../../materialMasks';
import type { PixelRect } from '../capture/layout/layoutTypes';

// mask-mode R10: the upload of a mask set. The returned image's drift (blur, antialiasing, a shifted background) must never become a
// material, so every pixel of a tile is classified at the tile's native size and written as exactly a palette colour or as "none".

/** The background colour a mask run sends (mask-generation R4: mid grey 0x808080) and the largest per-channel difference that still counts as it. */
export const MASK_BACKGROUND: BackgroundKey = { rgb: [128, 128, 128], tolerance: 40 };

export interface PaletteColours {
  hex: string; // #RRGGBB
}

export interface SnappedTile {
  width: number;
  height: number;
  rgba: Uint8Array; // top-down rows; palette colours at alpha 255, none at 0,0,0,0
}

/** Classifies a tile at its own size (no resampling, no cleanup) and writes each pixel's exact palette colour; the background class gets alpha 0. */
export function snapTileToPalette(tile: { width: number; height: number; rgba: Uint8Array }, palette: ReadonlyArray<PaletteColours>): SnappedTile {
  const labels = classifyPixelsToPalette({ width: tile.width, height: tile.height, channels: 4, data: tile.rgba }, palette, MASK_BACKGROUND);
  const colours = palette.map((entry) => hexToRgb(entry.hex));
  const rgba = new Uint8Array(labels.length * 4);
  labels.forEach((label, index) => {
    const colour = label === NONE_LABEL ? undefined : colours[label];
    if (!colour) return; // none (or a label outside the palette, which a palette-wide rule cannot give): stays 0,0,0,0
    rgba.set([colour[0], colour[1], colour[2], 255], index * 4);
  });
  return { width: tile.width, height: tile.height, rgba };
}

/**
 * Places a snapped tile into one layer of a sizePx square at `destination` (layer pixels, top-down, may be fractional) with nearest-neighbour
 * sampling at each layer pixel's centre; every pixel outside the destination is left as it is (none). `out` holds the layers bottom-up, the
 * order of a GL texture; `offset` is the first byte of this layer.
 */
export function placeSnappedTile(tile: SnappedTile, destination: PixelRect, sizePx: number, out: Uint8Array, offset: number): void {
  const x0 = Math.max(0, Math.floor(destination.x));
  const x1 = Math.min(sizePx, Math.ceil(destination.x + destination.w));
  const y0 = Math.max(0, Math.floor(destination.y));
  const y1 = Math.min(sizePx, Math.ceil(destination.y + destination.h));
  for (let y = y0; y < y1; y += 1) {
    const v = (y + 0.5 - destination.y) / destination.h;
    if (v < 0 || v >= 1) continue;
    const row = Math.min(tile.height - 1, Math.floor(v * tile.height));
    const target = offset + (sizePx - 1 - y) * sizePx * 4;
    for (let x = x0; x < x1; x += 1) {
      const u = (x + 0.5 - destination.x) / destination.w;
      if (u < 0 || u >= 1) continue;
      const column = Math.min(tile.width - 1, Math.floor(u * tile.width));
      const from = (row * tile.width + column) * 4;
      out.set(tile.rgba.subarray(from, from + 4), target + x * 4);
    }
  }
}

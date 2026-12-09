import type { PixelImage } from '@mat/maps';
import type { PackedLayout, TileRect } from '../layout/chooseLayout';

/** "Image 2 (Height)": the name an error and the log give an image (R47, R54). */
export const labelImage = (position: number, mapNames: readonly string[]): string => `Image ${position}${mapNames.length > 0 ? ` (${mapNames.join(', ')})` : ''}`;

export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** R48, R49: where a tile lies in the returned image: its cell as a fraction of the canvas applied to the returned size, no inset; nothing beyond the image. A lone map is the whole image. */
export function computeTileCrop(tile: TileRect, layout: PackedLayout, returnedWidth: number, returnedHeight: number): CropRect {
  if (layout.tiles.length === 1) return { x: 0, y: 0, width: returnedWidth, height: returnedHeight };
  const { canvas } = layout;
  const left = Math.round((tile.x / canvas.width) * returnedWidth);
  const top = Math.round((tile.y / canvas.height) * returnedHeight);
  const right = Math.round(((tile.x + tile.width) / canvas.width) * returnedWidth);
  const bottom = Math.round(((tile.y + tile.height) / canvas.height) * returnedHeight);
  const x = Math.max(0, left);
  const y = Math.max(0, top);
  return { x, y, width: Math.max(0, Math.min(returnedWidth, right) - x), height: Math.max(0, Math.min(returnedHeight, bottom) - y) };
}

function cropPixels(image: PixelImage, rect: CropRect): PixelImage {
  const { channels } = image;
  const data = new Uint8Array(rect.width * rect.height * channels);
  for (let row = 0; row < rect.height; row += 1) {
    const from = ((rect.y + row) * image.width + rect.x) * channels;
    data.set(image.data.subarray(from, from + rect.width * channels), row * rect.width * channels);
  }
  return { width: rect.width, height: rect.height, channels, data };
}

export type SplitOutcome = { ok: true; tiles: PixelImage[] } | { ok: false; message: string };

/**
 * R48, R49: cuts one tile per map from a returned image of any size, in the order of the layout's tiles. All tiles or none: a tile that cannot be cut
 * fails the image. The tiles keep their native cut size; the maps module scales them to S when it places them (maps R12).
 */
export function splitReturnedImage(label: string, layout: PackedLayout, image: PixelImage): SplitOutcome {
  const tiles: PixelImage[] = [];
  for (const tile of layout.tiles) {
    const rect = computeTileCrop(tile, layout, image.width, image.height);
    if (rect.width < 1 || rect.height < 1) return { ok: false, message: `${label}: a map could not be cut from the returned image.` };
    tiles.push(cropPixels(image, rect));
  }
  return { ok: true, tiles };
}

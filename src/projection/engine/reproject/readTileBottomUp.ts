import { SNAPSHOT_BACKGROUND, type CropRect } from '../capture/captureTypes';
import type { PixelRect } from '../capture/layout/layoutTypes';

const PADDING_COLOR = `#${SNAPSHOT_BACKGROUND.toString(16).padStart(6, '0')}`;

// Crops a tile out of the returned image (bilinear resample), draws it into `destination` of the context's sizePx x sizePx
// canvas (everything else is the snapshot background, R49, so mip sampling near the tile edge does not mix in black) and copies
// the canvas RGBA bytes into `out` at `offset` with the rows bottom-up, the order of a GL texture.
export function readTileBottomUp(
  context: OffscreenCanvasRenderingContext2D,
  bitmap: ImageBitmap,
  cropRect: CropRect,
  destination: PixelRect,
  sizePx: number,
  out: Uint8Array,
  offset: number,
): void {
  const { x, y, w, h } = cropRect;
  context.fillStyle = PADDING_COLOR;
  context.fillRect(0, 0, sizePx, sizePx);
  context.drawImage(bitmap, x * bitmap.width, y * bitmap.height, w * bitmap.width, h * bitmap.height, destination.x, destination.y, destination.w, destination.h);
  const topDown = context.getImageData(0, 0, sizePx, sizePx).data;
  for (let row = 0; row < sizePx; row += 1) {
    out.set(topDown.subarray(row * sizePx * 4, (row + 1) * sizePx * 4), offset + (sizePx - 1 - row) * sizePx * 4);
  }
}

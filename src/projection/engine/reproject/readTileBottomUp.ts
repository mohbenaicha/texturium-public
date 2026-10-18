import type { CropRect } from '../capture/captureTypes';

// Crops a tile out of the returned image (bilinear resample) into the context's sizePx x sizePx canvas and copies its RGBA
// bytes into `out` at `offset` with the rows bottom-up, the order of a GL texture.
export function readTileBottomUp(
  context: OffscreenCanvasRenderingContext2D,
  bitmap: ImageBitmap,
  cropRect: CropRect,
  sizePx: number,
  out: Uint8Array,
  offset: number,
): void {
  const { x, y, w, h } = cropRect;
  context.clearRect(0, 0, sizePx, sizePx);
  context.drawImage(bitmap, x * bitmap.width, y * bitmap.height, w * bitmap.width, h * bitmap.height, 0, 0, sizePx, sizePx);
  const topDown = context.getImageData(0, 0, sizePx, sizePx).data;
  for (let row = 0; row < sizePx; row += 1) {
    out.set(topDown.subarray(row * sizePx * 4, (row + 1) * sizePx * 4), offset + (sizePx - 1 - row) * sizePx * 4);
  }
}

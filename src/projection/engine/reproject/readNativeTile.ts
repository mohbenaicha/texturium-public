import type { CropRect } from '../capture/captureTypes';

// mask-mode R10: the tile as the returned image holds it, at its own pixel size (the crop rect rounded to whole pixels, drawn one to one,
// so nothing is resampled), as top-down RGBA bytes.
export function readNativeTile(bitmap: ImageBitmap, cropRect: CropRect): { width: number; height: number; rgba: Uint8Array } {
  const x = Math.min(bitmap.width - 1, Math.max(0, Math.round(cropRect.x * bitmap.width)));
  const y = Math.min(bitmap.height - 1, Math.max(0, Math.round(cropRect.y * bitmap.height)));
  const width = Math.max(1, Math.min(bitmap.width - x, Math.round(cropRect.w * bitmap.width)));
  const height = Math.max(1, Math.min(bitmap.height - y, Math.round(cropRect.h * bitmap.height)));
  const context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
  context.imageSmoothingEnabled = false;
  context.drawImage(bitmap, x, y, width, height, 0, 0, width, height);
  return { width, height, rgba: new Uint8Array(context.getImageData(0, 0, width, height).data) };
}

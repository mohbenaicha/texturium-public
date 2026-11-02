import { toCanvasSize } from './canvasSize';
import type { CanvasSize } from './layout/layoutTypes';

// Top-down RGBA bytes of a canvas as a PNG.
export async function encodePng(pixels: Uint8ClampedArray, canvas: number | CanvasSize): Promise<Blob> {
  const { width, height } = toCanvasSize(canvas);
  const surface = new OffscreenCanvas(width, height);
  surface.getContext('2d')!.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, width, height), 0, 0);
  return surface.convertToBlob({ type: 'image/png' });
}

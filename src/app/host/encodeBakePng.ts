import type { BakeResult } from '../../projection/engine';

// Mode R32: the bake's RGBA bytes (row 0 is v = 0, the order a glTF texture uses) as a PNG file.
export async function encodeBakePng({ pixels, sizePx }: BakeResult): Promise<Blob> {
  const canvas = new OffscreenCanvas(sizePx, sizePx);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('A 2D canvas is not available.');
  context.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, sizePx, sizePx), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

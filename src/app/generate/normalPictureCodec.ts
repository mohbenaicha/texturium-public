import type { PixelPicture } from '../../generation';

/** normal-map R9: reads a PNG (or any browser image) as raw RGBA at `side` x `side`, resized smoothly when it is another size. No colour management: the bytes are what the file holds. */
export async function decodePixelPicture(image: Blob, side: number): Promise<PixelPicture> {
  const bitmap = await createImageBitmap(image, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  try {
    const canvas = new OffscreenCanvas(side, side);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('A 2D canvas is not available.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, side, side);
    return { side, rgba: context.getImageData(0, 0, side, side).data };
  } finally {
    bitmap.close();
  }
}

/** The picture as a PNG file. */
export async function encodePixelPicture(picture: PixelPicture): Promise<Blob> {
  const canvas = new OffscreenCanvas(picture.side, picture.side);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('A 2D canvas is not available.');
  context.putImageData(new ImageData(picture.rgba as Uint8ClampedArray<ArrayBuffer>, picture.side, picture.side), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

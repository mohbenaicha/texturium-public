import type { PixelImage } from '../../materialMasks';

/** An image of 1, 3 or 4 channels as straight RGBA bytes; a grey value fills the three colour channels and the alpha is opaque. */
export function expandToRgba(image: PixelImage): Uint8ClampedArray<ArrayBuffer> {
  const count = image.width * image.height;
  const out = new Uint8ClampedArray(count * 4);
  const { data, channels } = image;
  for (let index = 0; index < count; index += 1) {
    const from = index * channels;
    const grey = channels === 1;
    out[index * 4] = data[from] ?? 0;
    out[index * 4 + 1] = grey ? (data[from] ?? 0) : (data[from + 1] ?? 0);
    out[index * 4 + 2] = grey ? (data[from] ?? 0) : (data[from + 2] ?? 0);
    out[index * 4 + 3] = channels === 4 ? (data[from + 3] ?? 255) : 255;
  }
  return out;
}

function drawn(image: PixelImage): OffscreenCanvas {
  const canvas = new OffscreenCanvas(image.width, image.height);
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('A 2D canvas is not available.');
  context.putImageData(new ImageData(expandToRgba(image), image.width, image.height), 0, 0);
  return canvas;
}

/** Mask-mode R14, R15: a grey map or the labels as a PNG file (grey in every colour channel, row 0 is v = 0). */
export const encodeGreyPng = (image: PixelImage): Promise<Blob> => drawn(image).convertToBlob({ type: 'image/png' });

/** The bitmap the viewport lays over a material channel. */
export const makeMapBitmap = (image: PixelImage): Promise<ImageBitmap> => createImageBitmap(drawn(image));

/** The first channel of a PNG as one byte per texel; null when the file cannot be read or has the wrong size (mask-mode R13). */
export async function readGreyBytes(blob: Blob, size?: number): Promise<{ bytes: Uint8Array; size: number } | null> {
  try {
    const bitmap = await createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
    try {
      if (bitmap.width !== bitmap.height || (size !== undefined && bitmap.width !== size)) return null;
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (context === null) return null;
      context.drawImage(bitmap, 0, 0);
      const rgba = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
      const bytes = new Uint8Array(bitmap.width * bitmap.height);
      for (let index = 0; index < bytes.length; index += 1) bytes[index] = rgba[index * 4] ?? 0;
      return { bytes, size: bitmap.width };
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  }
}

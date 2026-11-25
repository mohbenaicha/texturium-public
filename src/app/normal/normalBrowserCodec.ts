import type { PixelPicture } from '../../generation/normal/uprightTypes';
import { encodePixelPicture } from '../generate/normalPictureCodec';

// normal-reauthor R20: a normal map is data. Every read and every bitmap here keeps the bytes as they are: no colour conversion, no premultiplied alpha.
const EXACT = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const;

/** The PNG as raw RGBA at its own size; refuses a picture that is not square. */
export async function decodeNormalPng(blob: Blob): Promise<PixelPicture> {
  const bitmap = await createImageBitmap(blob, EXACT);
  try {
    if (bitmap.width !== bitmap.height) throw new Error('A normal map must be square.');
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (context === null) throw new Error('A 2D canvas is not available.');
    context.drawImage(bitmap, 0, 0);
    return { side: bitmap.width, rgba: context.getImageData(0, 0, bitmap.width, bitmap.height).data };
  } finally {
    bitmap.close();
  }
}

/** The pixels as the bitmap the viewport's texture holds. */
export function makeNormalBitmap(pixels: PixelPicture): Promise<ImageBitmap> {
  const image = new ImageData(pixels.rgba as Uint8ClampedArray<ArrayBuffer>, pixels.side, pixels.side);
  return createImageBitmap(image, EXACT);
}

/** A stored picture file as the bitmap the viewport's texture holds; null when it cannot be read. */
export async function decodeStoredBitmap(blob: Blob | null): Promise<ImageBitmap | null> {
  if (blob === null) return null;
  try {
    return await createImageBitmap(blob, EXACT);
  } catch {
    return null;
  }
}

export const encodeNormalPng = encodePixelPicture;

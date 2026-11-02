import { sourceFromBitmap, sourceFromSetImages, type ImageSize, type ImageSource } from '../../src/projection/engine/reproject/imageSource';

// A one-image source whose file is decoded by the (stubbed) createImageBitmap on every open, and closed by the engine.
export function sourceOfFile(blob: Blob, size: ImageSize = { width: 100, height: 100 }): ImageSource {
  return sourceFromSetImages({ sizes: [size], open: async () => ({ ok: true, value: await createImageBitmap(blob) }) });
}

// A one-image source over a bitmap its owner keeps open.
export const sourceOfBitmap = (bitmap: ImageBitmap): ImageSource => sourceFromBitmap(bitmap);

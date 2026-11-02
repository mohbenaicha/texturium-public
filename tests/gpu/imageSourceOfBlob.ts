import type { ImageSource } from '../../src/projection/engine/reproject/imageSource';
import { sourceFromSetImages } from '../../src/projection/engine/reproject/imageSource';

// A one-image source over an image file: its size is read once, and every open decodes the file again (the engine closes it).
export async function imageSourceOfBlob(blob: Blob): Promise<ImageSource> {
  const probe = await createImageBitmap(blob);
  const sizes = [{ width: probe.width, height: probe.height }];
  probe.close();
  return sourceFromSetImages({ sizes, open: async () => ({ ok: true, value: await createImageBitmap(blob) }) });
}

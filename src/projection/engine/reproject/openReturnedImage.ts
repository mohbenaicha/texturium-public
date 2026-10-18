import type { Result } from '../errors';

// The returned image as the entry-time steps receive it: the file, or a bitmap the caller has already decoded and keeps.
export type ReturnedImage = Blob | ImageBitmap;

export interface OpenedImage {
  bitmap: ImageBitmap;
  release(): void; // closes the bitmap only if this call decoded it; a caller-owned bitmap stays open
}

// Decodes the file once, or reuses the caller's bitmap, so passing one bitmap through the entry-time steps decodes the image once.
export async function openReturnedImage(image: ReturnedImage): Promise<Result<OpenedImage>> {
  if (!(image instanceof Blob)) return { ok: true, value: { bitmap: image, release: () => undefined } };
  try {
    const bitmap = await createImageBitmap(image);
    return { ok: true, value: { bitmap, release: () => bitmap.close() } };
  } catch (error) {
    return {
      ok: false,
      error: { code: 'internal', message: 'The returned image could not be read.', detail: error instanceof Error ? error.message : String(error) },
    };
  }
}

import type { Result } from '../errors';
import type { ReturnedImageRecord } from './captureTypes';

type ReadImageSize =(image: Blob) => Promise<{ width: number; height: number }>;

async function readImageSizeWithBrowser(image: Blob): Promise<{ width: number; height: number }> {
  const bitmap = await createImageBitmap(image);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return size;
}

async function computeSha256Hex(image: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await image.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// R11, R12 (amended 2026-12-10): the returned image must decode; its size and aspect are not checked. The record carries the content
// hash. The blob is only read, never changed.
export async function validateReturned(
  image: Blob,
  readImageSize: ReadImageSize = readImageSizeWithBrowser,
): Promise<Result<ReturnedImageRecord>> {
  let size: { width: number; height: number };
  try {
    size = await readImageSize(image);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: 'internal',
        message: 'The returned file is not a readable image.',
        detail: error instanceof Error ? error.message : String(error),
      },
    };
  }
  const sha256 = await computeSha256Hex(image);
  return { ok: true, value: { blobKey: sha256, sha256, width: size.width, height: size.height, mime: image.type } };
}

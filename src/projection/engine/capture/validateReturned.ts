import type { Result } from '../errors';
import type { AtlasRecord, ReturnedImageRecord } from './captureTypes';

export type ReadImageSize = (image: Blob) => Promise<{ width: number; height: number }>;

const ASPECT_TOLERANCE = 0.01;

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

// R11, R12: the returned image must be as square as the sent atlas; the record carries the content hash.
// The blob is only read, never changed.
export async function validateReturned(
  image: Blob,
  atlas: AtlasRecord,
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
  const longest = Math.max(size.width, size.height);
  if (longest === 0 || Math.abs(size.width - size.height) / longest > ASPECT_TOLERANCE) {
    return {
      ok: false,
      error: {
        code: 'aspect-mismatch',
        message: `The returned image is ${size.width}x${size.height}, but the ${atlas.sizePx}px atlas that was sent is square.`,
      },
    };
  }
  const sha256 = await computeSha256Hex(image);
  return { ok: true, value: { blobKey: sha256, sha256, width: size.width, height: size.height, mime: image.type } };
}

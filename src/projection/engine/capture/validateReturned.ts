import type { Result } from '../errors';
import { atlasSidePx, type AtlasRecord, type ReturnedImageRecord } from './captureTypes';

type ReadImageSize =(image: Blob) => Promise<{ width: number; height: number }>;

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

// Custom generation R17: a sheet is checked against the aspect of the canvas that was sent (width / height).
export interface ExpectedAspect {
  aspect: number;
}

function describeAspect(aspect: number): string {
  for (let denominator = 1; denominator <= 16; denominator += 1) {
    const numerator = aspect * denominator;
    if (Math.abs(numerator - Math.round(numerator)) < 0.02) return `${Math.round(numerator)}:${denominator}`;
  }
  return aspect.toFixed(2);
}

// R11, R12: the returned image must be as square as the sent atlas (or, for a custom sheet, have the sent aspect); the record
// carries the content hash. The blob is only read, never changed.
export async function validateReturned(
  image: Blob,
  sent: AtlasRecord | ExpectedAspect,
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
  if ('aspect' in sent) {
    const aspect = size.height === 0 ? 0 : size.width / size.height;
    if (longest === 0 || Math.abs(aspect - sent.aspect) / sent.aspect > ASPECT_TOLERANCE) {
      return {
        ok: false,
        error: { code: 'aspect-mismatch', message: `The returned image is ${size.width}x${size.height}, which is not the ${describeAspect(sent.aspect)} that was sent.` },
      };
    }
  } else if (longest === 0 || Math.abs(size.width - size.height) / longest > ASPECT_TOLERANCE) {
    return {
      ok: false,
      error: {
        code: 'aspect-mismatch',
        message: `The returned image is ${size.width}x${size.height}, but the ${atlasSidePx(sent)}px atlas that was sent is square.`,
      },
    };
  }
  const sha256 = await computeSha256Hex(image);
  return { ok: true, value: { blobKey: sha256, sha256, width: size.width, height: size.height, mime: image.type } };
}

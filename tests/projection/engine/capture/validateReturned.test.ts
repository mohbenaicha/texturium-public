import { describe, expect, it } from 'vitest';
import type { AtlasRecord } from '../../../../src/projection/engine/capture/captureTypes';
import { validateReturned } from '../../../../src/projection/engine/capture/validateReturned';

const atlas: AtlasRecord = { sizePx: 2048, cameraIds: [], squarePx: [], layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] };
const sizeOf = (width: number, height: number) => () => Promise.resolve({ width, height });
const blobOf = (...bytes: number[]) => new Blob([Uint8Array.from(bytes)], { type: 'image/png' });
const expectedHashOfEmpty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

describe('validateReturned', () => {
  it('R11 accepts an image with the sent 1:1 aspect', async () => {
    const result = await validateReturned(blobOf(1, 2, 3), atlas, sizeOf(1024, 1024));
    expect(result.ok).toBe(true);
    if (result.ok) expect([result.value.width, result.value.height, result.value.mime]).toEqual([1024, 1024, 'image/png']);
  });

  it('R11 accepts a size that differs by less than 1% (providers round dimensions)', async () => {
    expect((await validateReturned(blobOf(1), atlas, sizeOf(1024, 1020))).ok).toBe(true);
  });

  it('R11 rejects a different aspect with aspect-mismatch', async () => {
    const result = await validateReturned(blobOf(1), atlas, sizeOf(1536, 1024));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('aspect-mismatch');
  });

  it('R11 an image that cannot be read is an internal error, not a crash', async () => {
    const result = await validateReturned(blobOf(1), atlas, () => Promise.reject(new Error('bad image')));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
  });

  it('R12 the record carries the sha256 of the bytes, used as the blob key', async () => {
    const result = await validateReturned(new Blob([], { type: 'image/png' }), atlas, sizeOf(8, 8));
    expect(result.ok && result.value.sha256).toBe(expectedHashOfEmpty);
    expect(result.ok && result.value.blobKey).toBe(expectedHashOfEmpty);
  });

  it('R12 changing one byte changes the hash and the same bytes give the same hash', async () => {
    const a = await validateReturned(blobOf(1, 2, 3), atlas, sizeOf(8, 8));
    const b = await validateReturned(blobOf(1, 2, 4), atlas, sizeOf(8, 8));
    const c = await validateReturned(blobOf(1, 2, 3), atlas, sizeOf(8, 8));
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (a.ok && b.ok && c.ok) {
      expect(a.value.sha256).not.toBe(b.value.sha256);
      expect(a.value.sha256).toBe(c.value.sha256);
    }
  });

  it('R12 the engine never modifies the blob it validates', async () => {
    const blob = blobOf(9, 8, 7, 6);
    const before = new Uint8Array(await blob.arrayBuffer());
    await validateReturned(blob, atlas, sizeOf(8, 8));
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(Array.from(before));
    expect(blob.size).toBe(4);
  });
});

import { describe, expect, it } from 'vitest';
import { validateReturned } from '../../../../src/projection/engine/capture/validateReturned';

const sizeOf = (width: number, height: number) => () => Promise.resolve({ width, height });
const blobOf = (...bytes: number[]) => new Blob([Uint8Array.from(bytes)], { type: 'image/png' });
const expectedHashOfEmpty = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

describe('validateReturned', () => {
  it('R11 accepts a square image and records its size and type', async () => {
    const result = await validateReturned(blobOf(1, 2, 3), sizeOf(1024, 1024));
    expect(result.ok).toBe(true);
    if (result.ok) expect([result.value.width, result.value.height, result.value.mime]).toEqual([1024, 1024, 'image/png']);
  });

  it('R11 accepts an image of any aspect: the size is not checked against the sent canvas (amended 2026-12-10)', async () => {
    expect((await validateReturned(blobOf(1), sizeOf(1536, 1024))).ok).toBe(true);
    expect((await validateReturned(blobOf(1), sizeOf(2912, 1440))).ok).toBe(true);
    expect((await validateReturned(blobOf(1), sizeOf(1024, 1024))).ok).toBe(true);
  });

  it('R11 an image that cannot be read is an internal error, not a crash', async () => {
    const result = await validateReturned(blobOf(1), () => Promise.reject(new Error('bad image')));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('internal');
  });

  it('R12 the record carries the sha256 of the bytes, used as the blob key', async () => {
    const result = await validateReturned(new Blob([], { type: 'image/png' }), sizeOf(8, 8));
    expect(result.ok && result.value.sha256).toBe(expectedHashOfEmpty);
    expect(result.ok && result.value.blobKey).toBe(expectedHashOfEmpty);
  });

  it('R12 changing one byte changes the hash and the same bytes give the same hash', async () => {
    const a = await validateReturned(blobOf(1, 2, 3), sizeOf(8, 8));
    const b = await validateReturned(blobOf(1, 2, 4), sizeOf(8, 8));
    const c = await validateReturned(blobOf(1, 2, 3), sizeOf(8, 8));
    expect(a.ok && b.ok && c.ok).toBe(true);
    if (a.ok && b.ok && c.ok) {
      expect(a.value.sha256).not.toBe(b.value.sha256);
      expect(a.value.sha256).toBe(c.value.sha256);
    }
  });

  it('R12 the engine never modifies the blob it validates', async () => {
    const blob = blobOf(9, 8, 7, 6);
    const before = new Uint8Array(await blob.arrayBuffer());
    await validateReturned(blob, sizeOf(8, 8));
    expect(Array.from(new Uint8Array(await blob.arrayBuffer()))).toEqual(Array.from(before));
    expect(blob.size).toBe(4);
  });
});

describe('validateReturned for a custom sheet (custom R17)', () => {
  it('custom R17 a portrait sheet accepts a square answer: decoding is the only check', async () => {
    expect((await validateReturned(blobOf(1), sizeOf(1024, 1024))).ok).toBe(true);
  });

  it('custom R17 an unreadable answer is still an internal error', async () => {
    const result = await validateReturned(blobOf(1), () => Promise.reject(new Error('bad')));
    expect(!result.ok && result.error.code).toBe('internal');
  });
});

import { describe, expect, it, vi } from 'vitest';
import { stockSetImages } from '../../../src/app/host/enterSetFlow';

const set = { images: [{ width: 4, height: 8, blobKey: 'a' }] } as unknown as Parameters<typeof stockSetImages>[1];

describe('stockSetImages (upscale R5)', () => {
  it('TestR5_gives_the_stored_sizes_and_decodes_the_stored_image', async () => {
    const bitmap = {} as ImageBitmap;
    const images = stockSetImages('p', set, { store: { readBlob: vi.fn(async () => new Blob(['x'])) }, decodeImage: async () => bitmap });
    expect(images.sizes).toEqual([{ width: 4, height: 8 }]);
    await expect(images.open(0)).resolves.toEqual({ ok: true, value: bitmap });
  });

  it('TestR5_a_missing_or_unreadable_image_is_a_failed_open', async () => {
    const missing = stockSetImages('p', set, { store: { readBlob: async () => null }, decodeImage: vi.fn() });
    await expect(missing.open(0)).resolves.toMatchObject({ ok: false, error: { code: 'image-unreadable' } });
    const broken = stockSetImages('p', set, { store: { readBlob: async () => new Blob(['x']) }, decodeImage: async () => Promise.reject(new Error('bad')) });
    await expect(broken.open(0)).resolves.toMatchObject({ ok: false, error: { code: 'image-unreadable' } });
  });
});

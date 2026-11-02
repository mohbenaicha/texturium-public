import { describe, expect, it, vi } from 'vitest';
import { createImageCursor, sourceFromBitmap, sourceFromSetImages } from '../../../../src/projection/engine/reproject/imageSource';

const bitmapOf = (close = vi.fn()) => ({ width: 8, height: 8, close }) as unknown as ImageBitmap;

describe('imageSource', () => {
  it('custom R24 a set image source hands out the opener\'s bitmap and closes it on release', async () => {
    const close = vi.fn();
    const source = sourceFromSetImages({ sizes: [{ width: 8, height: 8 }], open: async () => ({ ok: true, value: bitmapOf(close) }) });
    const opened = await source.open(0);
    expect(opened.ok).toBe(true);
    if (!opened.ok) return;
    expect(close).not.toHaveBeenCalled();
    opened.value.release();
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('custom R24 an opener that fails gives image-unreadable naming the image', async () => {
    const source = sourceFromSetImages({ sizes: [{ width: 8, height: 8 }, { width: 8, height: 8 }], open: async () => ({ ok: false, error: { code: 'internal', message: 'file missing' } }) });
    const opened = await source.open(1);
    expect(!opened.ok && opened.error.code).toBe('image-unreadable');
    expect(!opened.ok && opened.error.message).toContain('image 2');
    expect(!opened.ok && opened.error.detail).toBe('file missing');
  });

  it('custom R24 an opener that throws gives image-unreadable too', async () => {
    const source = sourceFromSetImages({ sizes: [{ width: 8, height: 8 }], open: () => Promise.reject(new Error('boom')) });
    const opened = await source.open(0);
    expect(!opened.ok && [opened.error.code, opened.error.detail]).toEqual(['image-unreadable', 'boom']);
  });

  it('custom R24 an index outside the set is refused without calling the opener', async () => {
    const open = vi.fn();
    const source = sourceFromSetImages({ sizes: [{ width: 8, height: 8 }], open });
    const opened = await source.open(3);
    expect(!opened.ok && opened.error.code).toBe('image-unreadable');
    expect(open).not.toHaveBeenCalled();
  });

  it('custom R24 the cursor opens an image once while it is asked for again, and closes it when another is asked for', async () => {
    const closes = [vi.fn(), vi.fn()];
    const open = vi.fn(async (index: number) => ({ ok: true as const, value: bitmapOf(closes[index]) }));
    const cursor = createImageCursor(sourceFromSetImages({ sizes: [{ width: 8, height: 8 }, { width: 8, height: 8 }], open }));
    await cursor.open(0);
    await cursor.open(0);
    expect(open).toHaveBeenCalledTimes(1);
    await cursor.open(1);
    expect(closes[0]).toHaveBeenCalledTimes(1);
    expect(closes[1]).not.toHaveBeenCalled();
    cursor.release();
    expect(closes[1]).toHaveBeenCalledTimes(1);
    cursor.release();
    expect(closes[1]).toHaveBeenCalledTimes(1);
  });

  it('custom R21 a single bitmap is the one image, its size is the bitmap\'s and its owner keeps it open', async () => {
    const close = vi.fn();
    const source = sourceFromBitmap(bitmapOf(close));
    expect(source.sizes).toEqual([{ width: 8, height: 8 }]);
    const opened = await source.open(0);
    expect(opened.ok).toBe(true);
    if (opened.ok) opened.value.release();
    expect(close).not.toHaveBeenCalled();
  });
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { openReturnedImage } from '../../../../src/projection/engine/reproject/openReturnedImage';

function fakeBitmap() {
  return { width: 8, height: 8, close: vi.fn() } as unknown as ImageBitmap & { close: ReturnType<typeof vi.fn> };
}

describe('openReturnedImage', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('engine R11 decodes a file once and closes the bitmap on release', async () => {
    const bitmap = fakeBitmap();
    const decode = vi.fn(async () => bitmap);
    vi.stubGlobal('createImageBitmap', decode);
    const file = new Blob([Uint8Array.of(1, 2, 3)], { type: 'image/png' });
    const result = await openReturnedImage(file);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.bitmap).toBe(bitmap);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith(file);
    expect(bitmap.close).not.toHaveBeenCalled();
    result.value.release();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('engine R11 a bitmap the caller already decoded is reused without decoding and stays open after release', async () => {
    const decode = vi.fn();
    vi.stubGlobal('createImageBitmap', decode);
    const bitmap = fakeBitmap();
    const result = await openReturnedImage(bitmap);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.bitmap).toBe(bitmap);
    result.value.release();
    result.value.release();
    expect(bitmap.close).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
  });

  it('engine R11 a file that cannot be decoded is an internal error carrying the decoder message as detail', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => Promise.reject(new Error('corrupt data'))));
    const result = await openReturnedImage(new Blob([Uint8Array.of(0)]));
    expect(result).toEqual({ ok: false, error: { code: 'internal', message: 'The returned image could not be read.', detail: 'corrupt data' } });
  });

  it('engine R11 a decoder that rejects with a non-Error still gives a readable detail', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn(async () => Promise.reject('bad image')));
    const result = await openReturnedImage(new Blob([]));
    expect(result).toMatchObject({ ok: false, error: { code: 'internal', detail: 'bad image' } });
  });
});

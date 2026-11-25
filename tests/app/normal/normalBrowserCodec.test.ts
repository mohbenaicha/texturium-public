import { afterEach, describe, expect, it, vi } from 'vitest';
import { decodeNormalPng, decodeStoredBitmap, makeNormalBitmap } from '../../../src/app/normal/normalBrowserCodec';

const EXACT = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' };

class StubImageData {
  constructor(
    readonly data: Uint8ClampedArray,
    readonly width: number,
    readonly height: number,
  ) {}
}

function stubBrowser(bitmap: { width: number; height: number; close(): void }, texels: Uint8ClampedArray) {
  const createImageBitmap = vi.fn(async () => bitmap);
  vi.stubGlobal('createImageBitmap', createImageBitmap);
  vi.stubGlobal('ImageData', StubImageData);
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { drawImage: () => undefined, getImageData: () => ({ data: texels }) };
      }
    },
  );
  return createImageBitmap;
}

afterEach(() => vi.unstubAllGlobals());

describe('the normal map browser codec (normal-reauthor R20)', () => {
  it('normal-reauthor R20 pixels become a bitmap with no colour conversion and no premultiplied alpha, so a byte reaches the texture unchanged', async () => {
    const bitmap = { width: 1, height: 1, close: vi.fn() };
    const createImageBitmap = stubBrowser(bitmap, new Uint8ClampedArray(4));
    const pixels = { side: 1, rgba: new Uint8ClampedArray([100, 128, 255, 255]) };
    await makeNormalBitmap(pixels);
    const [image, options] = createImageBitmap.mock.calls[0] as unknown as [StubImageData, unknown];
    expect(Array.from(image.data)).toEqual([100, 128, 255, 255]);
    expect(options).toEqual(EXACT);
  });

  it('normal-reauthor R20 a stored picture is decoded for the viewport with no colour conversion; a file that will not decode gives null', async () => {
    const bitmap = { width: 1, height: 1, close: vi.fn() };
    const createImageBitmap = stubBrowser(bitmap, new Uint8ClampedArray(4));
    const blob = new Blob([new Uint8Array([1])]);
    expect(await decodeStoredBitmap(blob)).toBe(bitmap);
    expect(createImageBitmap).toHaveBeenCalledWith(blob, EXACT);
    createImageBitmap.mockRejectedValueOnce(new Error('not a picture'));
    expect(await decodeStoredBitmap(blob)).toBeNull();
    expect(await decodeStoredBitmap(null)).toBeNull();
  });

  it('normal-reauthor R20 the base is read as raw bytes with no colour conversion: 100 stays 100', async () => {
    const bitmap = { width: 1, height: 1, close: vi.fn() };
    const createImageBitmap = stubBrowser(bitmap, new Uint8ClampedArray([100, 128, 255, 255]));
    const blob = new Blob([new Uint8Array([1])]);
    const picture = await decodeNormalPng(blob);
    expect(createImageBitmap).toHaveBeenCalledWith(blob, EXACT);
    expect(picture).toEqual({ side: 1, rgba: new Uint8ClampedArray([100, 128, 255, 255]) });
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R20 a picture that is not square is refused and its bitmap is still released', async () => {
    const bitmap = { width: 2, height: 1, close: vi.fn() };
    stubBrowser(bitmap, new Uint8ClampedArray(8));
    await expect(decodeNormalPng(new Blob([new Uint8Array([1])]))).rejects.toThrow('square');
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
});

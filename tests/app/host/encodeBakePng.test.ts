import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeBakePng } from '../../../src/app/host/encodeBakePng';

afterEach(() => vi.unstubAllGlobals());

describe('encodeBakePng (mode R32)', () => {
  it('R32 draws the bake pixels on a canvas of the bake size and returns its PNG blob', async () => {
    const putImageData = vi.fn();
    const png = new Blob(['png'], { type: 'image/png' });
    const convertToBlob = vi.fn(async () => png);
    const created: number[][] = [];
    vi.stubGlobal('OffscreenCanvas', class { constructor(width: number, height: number) { created.push([width, height]); } getContext() { return { putImageData }; } convertToBlob = convertToBlob; });
    vi.stubGlobal('ImageData', class { constructor(readonly data: Uint8ClampedArray, readonly width: number, readonly height: number) {} });
    const pixels = new Uint8ClampedArray(2 * 2 * 4).fill(7);
    expect(await encodeBakePng({ pixels, sizePx: 2, touched: new Uint8Array(4), fillStats: {} as never })).toBe(png);
    expect(created).toEqual([[2, 2]]);
    expect(putImageData.mock.calls[0]?.[0]).toMatchObject({ data: pixels, width: 2, height: 2 });
    expect(convertToBlob).toHaveBeenCalledWith({ type: 'image/png' });
  });

  it('R32 a canvas without a 2D context is an error, not a silent empty file', async () => {
    vi.stubGlobal('OffscreenCanvas', class { getContext() { return null; } });
    await expect(encodeBakePng({ pixels: new Uint8ClampedArray(4), sizePx: 1, touched: new Uint8Array(1), fillStats: {} as never })).rejects.toThrow('2D canvas');
  });
});

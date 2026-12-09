import { describe, expect, it } from 'vitest';
import { listCanvases } from '../../../../src/generation/catalog/canvasRules';
import { NANO_BANANA_3_CANVASES, NANO_BANANA_3_RATIOS } from '../../../../src/generation/providers/gemini/nanoBanana3Canvases';

describe('Nano Banana 3 canvas table (R54)', () => {
  it('R54 the ratio list holds the 14 ratios of the table, 1:8 and 8:1 among them', () => {
    expect(NANO_BANANA_3_RATIOS).toHaveLength(14);
    expect(NANO_BANANA_3_RATIOS).toContainEqual([1, 8]);
    expect(NANO_BANANA_3_RATIOS).toContainEqual([8, 1]);
  });

  it('R54 each of the four keys offers the 14 ratios of the docs', () => {
    for (const key of ['1K', '2K', '4K', '8K']) expect(listCanvases(NANO_BANANA_3_CANVASES, key)).toHaveLength(14);
  });

  it('R54 1:8 at 1K is 352 x 2816 as the docs print it', () => {
    expect(listCanvases(NANO_BANANA_3_CANVASES, '1K')).toContainEqual({ width: 352, height: 2816 });
  });

  it('R54 21:9 at 1K is 1493 x 640', () => {
    expect(listCanvases(NANO_BANANA_3_CANVASES, '1K')).toContainEqual({ width: 1493, height: 640 });
  });

  it('R54 3:4 at 2K is 1752 x 2336', () => {
    expect(listCanvases(NANO_BANANA_3_CANVASES, '2K')).toContainEqual({ width: 1752, height: 2336 });
  });

  it('R54 16:9 at 8K is 10880 x 6120 and 4:1 at 4K is 8192 x 2048', () => {
    expect(listCanvases(NANO_BANANA_3_CANVASES, '8K')).toContainEqual({ width: 10880, height: 6120 });
    expect(listCanvases(NANO_BANANA_3_CANVASES, '4K')).toContainEqual({ width: 8192, height: 2048 });
  });

  it('R54 the 1K square is 1024 x 1024', () => {
    expect(listCanvases(NANO_BANANA_3_CANVASES, '1K')).toContainEqual({ width: 1024, height: 1024 });
  });
});

import { describe, expect, it } from 'vitest';
import { resampleStart } from '../../../../src/projection/engine/session/resampleStart';

// A square image with one grey level per texel (RGB equal, alpha 255), row 0 first.
const grey = (levels: number[]): Uint8ClampedArray => Uint8ClampedArray.from(levels.flatMap((level) => [level, level, level, 255]));
const levelsOf = (image: Uint8ClampedArray): number[] => Array.from({ length: image.length / 4 }, (_, t) => image[t * 4]!);

describe('resampleStart (engine R56)', () => {
  it('engine R56 the same side returns the image itself, no copy', () => {
    const image = grey([1, 2, 3, 4]);
    expect(resampleStart(image, 2, 2)).toBe(image);
  });

  it('engine R56 a different side gives a new image of that side and leaves the source as it was', () => {
    const image = grey([10, 20, 30, 40]);
    const bigger = resampleStart(image, 2, 4);
    expect(bigger).not.toBe(image);
    expect(bigger).toHaveLength(4 * 4 * 4);
    expect(levelsOf(image)).toEqual([10, 20, 30, 40]);
  });

  it('engine R56 enlarging keeps the corners and row 0 (v = 0) where it was', () => {
    const levels = levelsOf(resampleStart(grey([0, 100, 200, 250]), 2, 4));
    expect(levels[0]).toBe(0); // top-left stays the first texel
    expect(levels[3]).toBe(100); // top-right is the second texel
    expect(levels[12]).toBe(200); // bottom-left
    expect(levels[15]).toBe(250); // bottom-right
    expect(levels[0]! <= levels[1]! && levels[1]! <= levels[2]! && levels[2]! <= levels[3]!).toBe(true); // a smooth ramp along the top row
  });

  it('engine R56 shrinking by two averages each 2x2 block (bilinear at the block centre)', () => {
    const small = resampleStart(grey([0, 100, 100, 200, 0, 100, 100, 200, 40, 40, 80, 80, 40, 40, 80, 80].slice(0, 16)), 4, 2);
    expect(levelsOf(small)).toEqual([50, 150, 40, 80]);
  });

  it('engine R56 a flat image stays flat at any size, alpha included', () => {
    const flat = Uint8ClampedArray.from({ length: 3 * 3 * 4 }, (_, k) => [77, 88, 99, 200][k % 4]!);
    const out = resampleStart(flat, 3, 7);
    for (let t = 0; t < 49; t += 1) expect([...out.subarray(t * 4, t * 4 + 4)]).toEqual([77, 88, 99, 200]);
  });

  it('engine R56 a 1x1 image can be enlarged and a large one shrunk to 1x1 without leaving the data range', () => {
    expect(levelsOf(resampleStart(grey([123]), 1, 3))).toEqual(Array(9).fill(123));
    const one = resampleStart(grey([0, 255, 255, 0]), 2, 1);
    expect(one).toHaveLength(4);
    expect(one[0]).toBeGreaterThanOrEqual(0);
    expect(one[0]).toBeLessThanOrEqual(255);
  });
});

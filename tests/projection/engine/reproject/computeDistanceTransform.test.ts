import { describe, expect, it } from 'vitest';
import { computeDistanceTransform } from '../../../../src/projection/engine/reproject/computeDistanceTransform';

function bruteForce(valid: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let best = Infinity;
      for (let v = 0; v < height; v += 1) {
        for (let u = 0; u < width; u += 1) {
          if (valid[v * width + u] === 0) best = Math.min(best, Math.hypot(x - u, y - v));
        }
      }
      out[y * width + x] = best;
    }
  }
  return out;
}

function pseudoRandomMask(width: number, height: number, seed: number, density: number): Uint8Array {
  let state = seed;
  const mask = new Uint8Array(width * height);
  for (let i = 0; i < mask.length; i += 1) {
    state = (state * 1664525 + 1013904223) >>> 0;
    mask[i] = state / 2 ** 32 < density ? 0 : 1;
  }
  return mask;
}

describe('computeDistanceTransform', () => {
  it('R15 matches a brute-force Euclidean reference on random bitmaps', () => {
    for (const [width, height, seed, density] of [[23, 17, 7, 0.05], [31, 31, 99, 0.2], [16, 40, 5, 0.01]] as const) {
      const mask = pseudoRandomMask(width, height, seed, density);
      if (mask.every((value) => value === 1)) mask[0] = 0;
      const actual = computeDistanceTransform(mask, width, height);
      const expected = bruteForce(mask, width, height);
      for (let i = 0; i < expected.length; i += 1) expect(actual[i]).toBeCloseTo(expected[i]!, 4);
    }
  });

  it('R15 gives 0 on invalid pixels and exact 1 next to a single invalid pixel', () => {
    const mask = new Uint8Array(25).fill(1);
    mask[12] = 0;
    const distance = computeDistanceTransform(mask, 5, 5);
    expect(distance[12]).toBe(0);
    expect([distance[11], distance[13], distance[7], distance[17]]).toEqual([1, 1, 1, 1]);
    expect(distance[6]).toBeCloseTo(Math.SQRT2, 5);
  });

  it('R15 a bitmap with no invalid pixel gives a huge distance, not NaN', () => {
    const distance = computeDistanceTransform(new Uint8Array(9).fill(1), 3, 3);
    expect(Number.isFinite(distance[4])).toBe(true);
    expect(distance[4]!).toBeGreaterThan(1000);
  });
});

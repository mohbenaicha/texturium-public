import { describe, expect, it } from 'vitest';
import { keepIslandHeight } from '../../../../src/generation/normal/height/keepIslandHeight';

describe('keepIslandHeight', () => {
  it('normal-map R21 a kept island takes the height at its own texels, rounded to 8 bits; everything else is 0', () => {
    const owner = new Uint16Array([1, 2, 0, 1]); // island 0, island 1, nobody, island 0
    const base = keepIslandHeight(new Float32Array([0.5, 0.9, 0.7, 2]), [0], owner, 2);
    expect(base.side).toBe(2);
    expect([...base.rgba]).toEqual([128, 128, 128, 255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255, 255]);
  });
});

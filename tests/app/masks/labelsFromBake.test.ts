import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { labelsFromBake } from '../../../src/app/masks/labelsFromBake';

const PALETTE = paletteFor(3);

function rgbaOf(size: number, labelAt: (x: number, y: number) => number): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const hex = PALETTE[labelAt(x, y)]!.hex;
      const at = (y * size + x) * 4;
      pixels.set([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255], at);
    }
  }
  return pixels;
}

describe('labelsFromBake (mask-mode R11)', () => {
  it('mask-mode R11 reads exact palette colours as their labels, one byte per texel', () => {
    const labels = labelsFromBake(rgbaOf(8, (x) => (x < 4 ? 0 : 2)), 8, PALETTE);
    expect(labels).toHaveLength(64);
    expect([...labels.slice(0, 8)]).toEqual([0, 0, 0, 0, 2, 2, 2, 2]);
  });

  it('mask-mode R11 one 3 x 3 majority pass removes a one-texel feature', () => {
    const labels = labelsFromBake(rgbaOf(8, (x, y) => (x === 3 && y === 3 ? 1 : 0)), 8, PALETTE);
    expect([...labels].every((label) => label === 0)).toBe(true);
  });

  it('mask-mode R11 a thick feature survives and its own label wins a tie at a straight border', () => {
    const labels = labelsFromBake(rgbaOf(8, (x) => (x < 4 ? 0 : 1)), 8, PALETTE);
    expect([...labels.slice(0, 8)]).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
  });

  it('mask-mode R11 the window is clamped at the picture border, not wrapped', () => {
    const labels = labelsFromBake(rgbaOf(4, (x) => (x === 0 ? 1 : 0)), 4, PALETTE);
    expect(labels[0]).toBe(1); // clamped: the left column keeps its own label; a wrapped window would take the right side's
  });
});

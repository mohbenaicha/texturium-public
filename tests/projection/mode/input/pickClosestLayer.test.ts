import { describe, expect, it } from 'vitest';
import { pickClosestLayer, rankClosestLayers, type Direction } from '../../../../src/projection/mode/input/pickClosestLayer';

// The six core cameras look along these (target minus position of Front, Right, Back, Left, Top, Bottom).
const CORE: Direction[] = [
  { x: 0, y: 0, z: -1 }, // Front: camera on +z looking at the model
  { x: -1, y: 0, z: 0 }, // Right: camera on +x
  { x: 0, y: 0, z: 1 }, // Back
  { x: 1, y: 0, z: 0 }, // Left
  { x: 0, y: -1, z: 0 }, // Top: camera above
  { x: 0, y: 1, z: 0 }, // Bottom
];
const unit = (x: number, y: number, z: number): Direction => {
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
};

describe('rankClosestLayers', () => {
  it('R27 an orbit camera looking along a core direction ranks that layer first', () => {
    for (const [layer, direction] of CORE.entries()) expect(pickClosestLayer(direction, CORE)).toBe(layer);
  });

  it('R27 an orbit camera between two views ranks the nearer one first and gives all six layers', () => {
    const ranking = rankClosestLayers(unit(0.2, 0, -1), CORE); // mostly Front, a little toward Left
    expect(ranking[0]).toBe(0);
    expect(ranking[1]).toBe(3);
    expect([...ranking].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('R27 equally close layers go to the lowest layer number', () => {
    expect(pickClosestLayer(unit(-1, 0, -1), CORE)).toBe(0); // exactly between Front (0) and Right (1)
    expect(pickClosestLayer(unit(1, 0, 1), CORE)).toBe(2); // Back (2) and Left (3)
    expect(rankClosestLayers(unit(-1, 0, -1), CORE).slice(0, 2)).toEqual([0, 1]);
  });

  it('R27 a difference smaller than rounding error is still a tie', () => {
    expect(pickClosestLayer({ x: -0.7071067, y: 0, z: -0.7071069 }, CORE)).toBe(0);
    expect(pickClosestLayer({ x: -0.7071069, y: 0, z: -0.7071067 }, CORE)).toBe(0);
  });

  it('R27 a chain of near-ties cannot carry the pick outside the tolerance of the best layer', () => {
    // Front, Right and Top are 0.75e-6 apart in a row; Front and Top are 1.5e-6 apart, so Front is not a tie with the best (Top).
    const orbit = { x: -1.0000013, y: -1.0000026, z: -1 };
    expect(pickClosestLayer(orbit, CORE)).toBe(1);
    expect(rankClosestLayers(orbit, CORE).slice(0, 3)).toEqual([1, 4, 0]);
    expect(pickClosestLayer({ x: -1, y: -1.0000026, z: -1.0000013 }, CORE)).toBe(0); // the mirror chain: Front and Top tie with the best
  });

  it('R18 the three closest layers come first for an orbit camera looking from a corner', () => {
    expect(rankClosestLayers(unit(-1, -1, -1), CORE).slice(0, 3)).toEqual([0, 1, 4]); // Front, Right, Top
  });

  it('R27 the orbit direction is not changed, and a direction that is not unit length ranks the same', () => {
    const orbit = { x: -2, y: 0, z: -2.1 };
    const before = { ...orbit };
    expect(pickClosestLayer(orbit, CORE)).toBe(0);
    expect(orbit).toEqual(before);
    expect(pickClosestLayer({ x: 0, y: 0, z: -50 }, CORE)).toBe(0);
  });

  it('R27 no layers gives an empty ranking and no pick', () => {
    expect(rankClosestLayers({ x: 0, y: 0, z: -1 }, [])).toEqual([]);
    expect(pickClosestLayer({ x: 0, y: 0, z: -1 }, [])).toBeNull();
  });
});

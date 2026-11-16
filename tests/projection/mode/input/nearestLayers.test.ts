import { describe, expect, it } from 'vitest';
import { nearestLayers } from '../../../../src/projection/mode/input/nearestLayers';
import type { Direction } from '../../../../src/projection/mode/input/pickClosestLayer';

const CORE: Direction[] = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];
const unit = (x: number, y: number, z: number): Direction => {
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
};
const near = (flags: boolean[]): number[] => flags.flatMap((on, layer) => (on ? [layer] : []));

describe('nearestLayers', () => {
  it('R18 marks the three cameras closest to the orbit camera', () => {
    expect(near(nearestLayers({ orbitViewDirection: unit(-1, -1, -1), viewDirections: CORE }))).toEqual([0, 1, 4]); // Front, Right, Top
  });

  it('R18 looking straight along one camera marks that camera, and ties go to the lower numbers', () => {
    expect(nearestLayers({ orbitViewDirection: CORE[2] ?? null, viewDirections: CORE })[2]).toBe(true);
    expect(near(nearestLayers({ orbitViewDirection: unit(-1, -1, -1), viewDirections: CORE }))).toEqual([0, 1, 4]);
  });

  it('R18 with no camera direction yet nothing is marked', () => {
    expect(near(nearestLayers({ orbitViewDirection: null, viewDirections: CORE }))).toEqual([]);
  });

  it('custom R22 a layer without an image is never marked; the three are counted among the layers that have one', () => {
    const enabledLayers = [true, true, false, true, true, true];
    const result = nearestLayers({ orbitViewDirection: unit(0, 0, 1), viewDirections: CORE, enabledLayers });
    expect(near(result)).toHaveLength(3);
    expect(result[2]).toBe(false);
  });

  it('R18 the result always has six entries, even when fewer camera directions are known', () => {
    const result = nearestLayers({ orbitViewDirection: CORE[0] ?? null, viewDirections: CORE.slice(0, 2) });
    expect(result).toHaveLength(6);
    expect(near(result)).toEqual([0, 1]);
  });
});

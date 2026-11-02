import { describe, expect, it } from 'vitest';
import { computeAccents } from '../../../../src/projection/mode/input/computeAccents';
import type { Direction } from '../../../../src/projection/mode/input/pickClosestLayer';

const CORE: Direction[] = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];
const NONE = [false, false, false, false, false, false];
const unit = (x: number, y: number, z: number): Direction => {
  const length = Math.hypot(x, y, z);
  return { x: x / length, y: y / length, z: z / length };
};
const lit = (flags: boolean[]): number[] => flags.flatMap((on, layer) => (on ? [layer] : []));

describe('computeAccents', () => {
  it('R18 when not orbiting the background channel lights every active layer', () => {
    const result = computeAccents({ activeLayers: [true, false, true, false, false, true], orbiting: false, orbitViewDirection: CORE[0] ?? null, viewDirections: CORE });
    expect(result.channel).toBe('background');
    expect(lit(result.lit)).toEqual([0, 2, 5]);
  });

  it('custom R22 a layer without an image is never lit, and the border channel counts the nearest three among the layers that have one', () => {
    const enabledLayers = [true, true, false, true, true, true];
    const flat = computeAccents({ activeLayers: [true, false, true, false, false, false], orbiting: false, orbitViewDirection: null, viewDirections: CORE, enabledLayers });
    expect(lit(flat.lit)).toEqual([0]);
    const orbit = computeAccents({ activeLayers: NONE, orbiting: true, orbitViewDirection: unit(0, 0, 1), viewDirections: CORE, enabledLayers });
    expect(orbit.channel).toBe('border');
    expect(lit(orbit.lit)).toHaveLength(3);
    expect(orbit.lit[2]).toBe(false);
  });

  it('R18 when not orbiting with no active layer nothing is lit', () => {
    expect(lit(computeAccents({ activeLayers: NONE, orbiting: false, orbitViewDirection: null, viewDirections: CORE }).lit)).toEqual([]);
  });

  it('R18 while orbiting the border channel lights the three closest cameras and not the active layers', () => {
    const result = computeAccents({ activeLayers: [false, false, false, true, true, true], orbiting: true, orbitViewDirection: unit(-1, -1, -1), viewDirections: CORE });
    expect(result.channel).toBe('border');
    expect(lit(result.lit)).toEqual([0, 1, 4]); // Front, Right, Top
  });

  it('R18 the two channels never show together: even with every layer active, orbiting lights only three', () => {
    const everyone = [true, true, true, true, true, true];
    const orbiting = computeAccents({ activeLayers: everyone, orbiting: true, orbitViewDirection: unit(0.1, 0.2, -1), viewDirections: CORE });
    expect(lit(orbiting.lit)).toHaveLength(3);
    const still = computeAccents({ activeLayers: everyone, orbiting: false, orbitViewDirection: unit(0.1, 0.2, -1), viewDirections: CORE });
    expect(lit(still.lit)).toHaveLength(6);
  });

  it('R18 looking straight along one camera lights that camera first, with ties going to the lower numbers', () => {
    const along = computeAccents({ activeLayers: NONE, orbiting: true, orbitViewDirection: CORE[2] ?? null, viewDirections: CORE });
    expect(along.lit[2]).toBe(true);
    // Exactly between Front and Right and Top: all three tie for the lead, the others follow in order.
    const corner = computeAccents({ activeLayers: NONE, orbiting: true, orbitViewDirection: unit(-1, -1, -1), viewDirections: CORE });
    expect(lit(corner.lit)).toEqual([0, 1, 4]);
  });

  it('R18 while orbiting with no camera direction yet nothing is lit', () => {
    const result = computeAccents({ activeLayers: [true, true, true, true, true, true], orbiting: true, orbitViewDirection: null, viewDirections: CORE });
    expect(result.channel).toBe('border');
    expect(lit(result.lit)).toEqual([]);
  });

  it('R18 the result always has six entries, even when fewer camera directions are known', () => {
    const result = computeAccents({ activeLayers: NONE, orbiting: true, orbitViewDirection: CORE[0] ?? null, viewDirections: CORE.slice(0, 2) });
    expect(result.lit).toHaveLength(6);
    expect(lit(result.lit)).toEqual([0, 1]);
  });
});

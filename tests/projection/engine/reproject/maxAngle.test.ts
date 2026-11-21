import { describe, expect, it } from 'vitest';
import { DEFAULT_MAX_ANGLE_DEG, MAX_ANGLE_RANGE_DEG, computeCutCos, resolveMaxAngleDeg } from '../../../../src/projection/engine/reproject/maxAngle';

describe('max projection angle (engine R55)', () => {
  it('engine R55 the range is 10 to 90 degrees and the default is 90, the plain facing test', () => {
    expect(MAX_ANGLE_RANGE_DEG).toEqual({ min: 10, max: 90 });
    expect(DEFAULT_MAX_ANGLE_DEG).toBe(90);
  });

  it('engine R55 at 90 degrees the cut cosine is exactly 0, so the shader keeps the R13 facing test cos > 0', () => {
    expect(computeCutCos(90)).toBe(0);
  });

  it('engine R55 a smaller angle gives the cosine of that angle: 60 degrees cuts at 0.5, 10 degrees at about 0.985', () => {
    expect(computeCutCos(60)).toBeCloseTo(0.5, 12);
    expect(computeCutCos(10)).toBeCloseTo(Math.cos((10 * Math.PI) / 180), 12);
    expect(computeCutCos(45)).toBeGreaterThan(computeCutCos(70)); // a smaller angle cuts more
  });

  it('engine R55 an absent or non-finite stored angle reads as 90', () => {
    expect(resolveMaxAngleDeg(undefined)).toBe(90);
    expect(resolveMaxAngleDeg(Number.NaN)).toBe(90);
    expect(resolveMaxAngleDeg(Number.POSITIVE_INFINITY)).toBe(90);
  });

  it('engine R55 an angle outside 10..90 is clamped to the nearest end and one inside is kept as it is', () => {
    expect(resolveMaxAngleDeg(3)).toBe(10);
    expect(resolveMaxAngleDeg(-20)).toBe(10);
    expect(resolveMaxAngleDeg(120)).toBe(90);
    expect(resolveMaxAngleDeg(10)).toBe(10);
    expect(resolveMaxAngleDeg(72.5)).toBe(72.5);
  });
});

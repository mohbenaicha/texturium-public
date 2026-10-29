import { describe, expect, it } from 'vitest';
import {
  EXCLUSIVE_GAIN_START,
  EXCLUSIVE_VALUE_START,
  computeExclusiveFactor,
  computeExclusiveness,
} from '../../../../src/projection/engine/weights/layerExclusivity';

describe('engine R52 exclusive layer', () => {
  it('R52: the exclusive range starts at layer value 0.9 and brush gain 1.8', () => {
    expect(EXCLUSIVE_VALUE_START).toBe(0.9);
    expect(EXCLUSIVE_GAIN_START).toBe(1.8);
  });

  it('R52: a layer at the default value and gain is not exclusive at all', () => {
    expect(computeExclusiveness(0.5, 1)).toBe(0);
    expect(computeExclusiveness(0.9, 1.8)).toBe(0);
  });

  it('R52: the top of the layer value range is fully exclusive, and so is the top of the gain range', () => {
    expect(computeExclusiveness(1, 1)).toBe(1);
    expect(computeExclusiveness(0.5, 2)).toBe(1);
  });

  it('R52: exclusiveness rises smoothly from 0 to 1 across the top of either range', () => {
    let previousValue = -1;
    let previousGain = -1;
    for (let step = 0; step <= 10; step += 1) {
      const byValue = computeExclusiveness(0.9 + step * 0.01, 1);
      const byGain = computeExclusiveness(0.5, 1.8 + step * 0.02);
      expect(byValue).toBeGreaterThanOrEqual(previousValue);
      expect(byGain).toBeGreaterThanOrEqual(previousGain);
      previousValue = byValue;
      previousGain = byGain;
    }
    expect(computeExclusiveness(0.95, 1)).toBeCloseTo(0.5, 6);
    expect(computeExclusiveness(0.5, 1.9)).toBeCloseTo(0.5, 6);
  });

  it('R52: the larger of the value and gain exclusiveness counts', () => {
    expect(computeExclusiveness(0.95, 1.9)).toBeCloseTo(0.5, 6);
    expect(computeExclusiveness(0.975, 1.9)).toBeGreaterThan(0.5);
  });

  it('R52: with nobody exclusive every layer keeps its full weight', () => {
    expect(computeExclusiveFactor(0, 0)).toBe(1);
  });

  it('R52: an exclusive layer leaves the others at weight 0 and keeps its own', () => {
    expect(computeExclusiveFactor(1, 1)).toBe(1);
    expect(computeExclusiveFactor(0, 1)).toBe(0);
  });

  it('R52: two exclusive layers both keep their weight, so they share the texel by G m b', () => {
    expect(computeExclusiveFactor(1, 1)).toBe(1);
  });

  it('R52: a partly exclusive layer takes weight from the others gradually', () => {
    expect(computeExclusiveFactor(0, 0.4)).toBeCloseTo(0.6, 6);
    expect(computeExclusiveFactor(0.4, 0.4)).toBe(1);
  });
});

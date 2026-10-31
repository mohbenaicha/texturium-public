import { describe, expect, it } from 'vitest';
import { computeExclusiveFactor, computeExclusiveness } from '../../../../src/projection/engine/weights/layerExclusivity';
import { computeEqualizeTarget, computeGainWeight } from '../../../../src/projection/engine/weights/gainWeight';

// Share of layer A in an even two-layer overlap (layer B at gain 1) with exclusivity (R52), as the live blend computes it.
function shareOfA(gain: number): number {
  const exclusiveA = computeExclusiveness(0.5, gain);
  const strongest = exclusiveA;
  const wA = computeGainWeight(gain) * computeExclusiveFactor(exclusiveA, strongest);
  const wB = computeGainWeight(1) * computeExclusiveFactor(0, strongest);
  return wA / (wA + wB);
}

describe('engine R13 gain weight', () => {
  it('R13: gain 0 gives no weight and gain 1 the neutral weight 1', () => {
    expect(computeGainWeight(0)).toBe(0);
    expect(computeGainWeight(1)).toBe(1);
  });

  it('R13: below gain 1.8 half the gain is the layer share of an even two-layer overlap', () => {
    for (const gain of [0.2, 0.5, 1, 1.3, 1.6, 1.8]) {
      const weight = computeGainWeight(gain);
      expect(weight / (weight + 1)).toBeCloseTo(gain / 2, 10);
    }
  });

  it('R13: the weight stops growing at gain 1.8, where the exclusive ramp of R52 takes over', () => {
    expect(computeGainWeight(1.8)).toBeCloseTo(9, 10);
    expect(computeGainWeight(1.95)).toBeCloseTo(9, 10);
    expect(computeGainWeight(2)).toBeCloseTo(9, 10);
  });

  it('R13: equal steps of gain are equal steps of share, up and down from the neutral gain', () => {
    expect(shareOfA(1.3) - shareOfA(1)).toBeCloseTo(shareOfA(1) - shareOfA(0.7), 10);
  });

  it('R52: the share rises through the exclusive ramp without a step and is 1 at gain 2', () => {
    expect(shareOfA(1.8)).toBeCloseTo(0.9, 10);
    expect(shareOfA(2)).toBe(1);
    let previous = shareOfA(1.8);
    for (let gain = 1.85; gain <= 2.0001; gain += 0.05) {
      const share = shareOfA(Math.min(2, gain));
      expect(share).toBeGreaterThanOrEqual(previous);
      expect(share - previous).toBeLessThan(0.04);
      previous = share;
    }
  });
});

describe('engine R25 equalize target', () => {
  it('R25: a layer that already has the mean weight keeps gain 1, none gets gain 0, a far weaker one is capped at 1.8', () => {
    expect(computeEqualizeTarget(1)).toBeCloseTo(1, 10);
    expect(computeEqualizeTarget(0)).toBe(0);
    expect(computeEqualizeTarget(9)).toBeCloseTo(1.8, 10);
    expect(computeEqualizeTarget(500)).toBeCloseTo(1.8, 10);
  });

  it('R25: the target is the gain whose weight is the wanted weight ratio', () => {
    for (const ratio of [0.1, 0.5, 1, 2.5, 8]) expect(computeGainWeight(computeEqualizeTarget(ratio))).toBeCloseTo(ratio, 10);
  });

  it('R25: the target is never in the exclusive range, whatever the ratio', () => {
    for (const ratio of [0, 0.3, 1, 4, 9, 50, 1e6]) expect(computeEqualizeTarget(ratio)).toBeLessThanOrEqual(1.8 + 1e-12);
  });
});

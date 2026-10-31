import { describe, expect, it } from 'vitest';
import { COVERAGE_FLOW, computeStepFraction, raiseCoverage } from '../../../../src/projection/engine/weights/strokeCoverage';

// The brush falloff of R24: 1 inside hardness * radius, smoothstep down to 0 at the radius.
function falloff(distance: number, hardness: number): number {
  const edge = hardness;
  if (distance <= edge) return 1;
  if (distance >= 1) return 0;
  const t = (distance - edge) / (1 - edge);
  return 1 - t * t * (3 - 2 * t);
}

// One straight pass over a pixel `lateral` radii off the path: stamps `spacing` radii apart, each with exposure = spacing.
function coverageAfterPass(lateral: number, spacing: number, hardness = 0.5): number {
  let coverage = 0;
  for (let along = -2; along <= 2 + 1e-9; along += spacing) coverage = raiseCoverage(coverage, falloff(Math.hypot(along, lateral), hardness), spacing);
  return coverage;
}

describe('engine R53 stroke coverage', () => {
  it('R53: the flow is 0.9 per radius of travel', () => {
    expect(COVERAGE_FLOW).toBe(0.9);
  });

  it('R53: a stamp with no exposure, or a falloff at or below the coverage, changes nothing', () => {
    expect(raiseCoverage(0.3, 1, 0)).toBe(0.3);
    expect(raiseCoverage(0.6, 0.4, 0.5)).toBe(0.6);
    expect(raiseCoverage(0.5, 0.5, 1)).toBe(0.5);
  });

  it('R53: a stamp raises the coverage toward the falloff by 1 - (1 - flow)^exposure of the gap', () => {
    const share = 1 - Math.pow(1 - COVERAGE_FLOW, 0.25);
    expect(raiseCoverage(0, 1, 0.25)).toBeCloseTo(share, 10);
    expect(raiseCoverage(0.2, 0.8, 0.25)).toBeCloseTo(0.2 + share * 0.6, 10);
  });

  it('R53: the coverage never passes the falloff however long the exposure, and a long exposure reaches it', () => {
    let coverage = 0;
    for (let i = 0; i < 400; i += 1) {
      coverage = raiseCoverage(coverage, 0.7, 0.05);
      expect(coverage).toBeLessThanOrEqual(0.7);
    }
    expect(coverage).toBe(0.7);
    expect(raiseCoverage(0, 1, 1000)).toBe(1);
  });

  it('R53: a hard core reaches exactly 1 (the coverage snaps to the falloff within 0.001)', () => {
    let coverage = 0;
    for (let i = 0; i < 40; i += 1) coverage = raiseCoverage(coverage, 1, 0.25);
    expect(coverage).toBe(1);
  });

  it('R53: one straight pass at hardness 0.5 covers the centre line between 0.93 and 0.97', () => {
    const centre = coverageAfterPass(0, 0.25);
    expect(centre).toBeGreaterThan(0.93);
    expect(centre).toBeLessThan(0.97);
  });

  it('R53: a pass keeps a soft edge: the coverage falls smoothly from the core to 0 at the radius', () => {
    const across = [0, 0.3, 0.5, 0.6, 0.7, 0.8, 0.9, 1].map((lateral) => coverageAfterPass(lateral, 0.25));
    for (let i = 1; i < across.length; i += 1) expect(across[i]).toBeLessThan(across[i - 1]!);
    expect(across[across.length - 1]).toBe(0);
    expect(across[4]!).toBeGreaterThan(0.35); // 0.7 radius: well inside the soft rim, not already 0 or 1
    expect(across[4]!).toBeLessThan(0.6);
  });

  it('R53: a pass at spacing 0.25 radius is within 2 points of the same pass at spacing 0.05 radius', () => {
    for (const lateral of [0, 0.25, 0.5, 0.6, 0.7, 0.8, 0.9]) {
      expect(Math.abs(coverageAfterPass(lateral, 0.25) - coverageAfterPass(lateral, 0.05))).toBeLessThan(0.02);
    }
  });

  it('R53: scrubbing back and forth inside one stroke converges to the brush profile and never passes it', () => {
    for (const lateral of [0, 0.5, 0.7, 0.9]) {
      let coverage = 0;
      for (let pass = 0; pass < 12; pass += 1) {
        for (let along = -1; along <= 1; along += 0.25) coverage = raiseCoverage(coverage, falloff(Math.hypot(pass % 2 === 0 ? along : -along, lateral), 0.5), 0.25);
      }
      expect(coverage).toBeLessThanOrEqual(falloff(lateral, 0.5) + 1e-12);
      expect(coverage).toBeGreaterThan(falloff(lateral, 0.5) - 0.06);
    }
  });
});

describe('engine R24 step fraction', () => {
  // The gain after a stroke is T + (b0 - T)(1 - S A) however the coverage got to A.
  it('R24: stepping the gain by the fraction of each coverage increase gives the closed form of the whole stroke', () => {
    for (const strength of [0.2, 0.5, 0.9, 1]) {
      for (const target of [0, 1, 2]) {
        const start = 1.3;
        let gain = start;
        let coverage = 0;
        for (const next of [0.1, 0.35, 0.6, 0.62, 0.95, 1]) {
          gain += (target - gain) * computeStepFraction(strength, coverage, next);
          coverage = next;
        }
        expect(gain).toBeCloseTo(target + (start - target) * (1 - strength * coverage), 9);
      }
    }
  });

  it('R24: no growth of the coverage is no step, and a spent stroke (strength times coverage 1) goes straight to the target', () => {
    expect(computeStepFraction(0.5, 0.4, 0.4)).toBe(0);
    expect(computeStepFraction(1, 1, 1)).toBe(0);
    expect(computeStepFraction(1, 1, 1.0001)).toBe(1);
  });

  it('R24: strength 0 never moves the gain', () => {
    expect(computeStepFraction(0, 0, 1)).toBe(0);
  });

  it('R24: separate strokes accumulate: n strokes at strength S reach 1 - (1 - S)^n of the way', () => {
    const strength = 0.5;
    let gain = 1; // add, target 2
    for (let stroke = 0; stroke < 3; stroke += 1) gain += (2 - gain) * computeStepFraction(strength, 0, 1);
    expect(gain).toBeCloseTo(2 - Math.pow(1 - strength, 3), 9);
  });
});

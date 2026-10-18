import { describe, expect, it } from 'vitest';
import { edgeProfile } from '../../../../src/projection/engine/weights/edgeProfile';

const RMAX = 80;
const distances = [0, 5, 20, 40, 80, 200];
const values = [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1];

describe('edgeProfile', () => {
  it('R40 the neutral value 0.5 gives a multiplier of exactly 1 at every distance', () => {
    for (const r of distances) expect(edgeProfile(0.5, r, RMAX)).toBe(1);
  });

  it('R40 the multiplier never decreases as the layer value rises, at every distance', () => {
    for (const r of distances) {
      for (let i = 1; i < values.length; i += 1) {
        expect(edgeProfile(values[i]!, r, RMAX)).toBeGreaterThanOrEqual(edgeProfile(values[i - 1]!, r, RMAX));
      }
    }
  });

  it('R40 raising adds more weight deep inside than at the edge, up to a maximum of 2', () => {
    expect(edgeProfile(1, 0, RMAX)).toBe(1);
    expect(edgeProfile(1, RMAX, RMAX)).toBe(2);
    expect(edgeProfile(0.75, 60, RMAX)).toBeGreaterThan(edgeProfile(0.75, 10, RMAX));
    for (const r of distances) expect(edgeProfile(1, r, RMAX)).toBeLessThanOrEqual(2);
  });

  it('R40 lowering removes more weight at the edge than inside', () => {
    expect(edgeProfile(0.25, 0, RMAX)).toBeLessThan(edgeProfile(0.25, 60, RMAX));
    expect(edgeProfile(0.25, 0, RMAX)).toBeLessThan(1);
  });

  it('R40 the value 0 removes the layer completely, everywhere', () => {
    for (const r of distances) expect(edgeProfile(0, r, RMAX)).toBe(0);
  });

  it('R40 the multiplier grows with distance from the edge and stops at the cap distance', () => {
    expect(edgeProfile(0.75, 200, RMAX)).toBe(edgeProfile(0.75, RMAX, RMAX));
    expect(edgeProfile(0.25, 200, RMAX)).toBe(edgeProfile(0.25, RMAX, RMAX));
  });
});

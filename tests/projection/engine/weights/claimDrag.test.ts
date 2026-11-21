import { describe, expect, it } from 'vitest';
import { addToActiveLayersForClaim, CLAIM_HOLD_VALUE } from '../../../../src/projection/engine/weights/claimDrag';
import { edgeProfile } from '../../../../src/projection/engine/weights/edgeProfile';
import { CLAIM_VALUE, selectWinner, type WinnerCandidate } from '../../../../src/projection/engine/weights/hardBlendWinner';
import type { LayerValues } from '../../../../src/projection/engine/weights/layerValues';

const ONLY_FIRST = [true, false, false, false, false, false];
const neutral = (): LayerValues => ({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
const RMAX = 100;

// A line of texels seen by layer 0 (inside its image, distance to its edge growing) and layer 1 (face-on everywhere), the rival.
function winnersOf(values: LayerValues, deadForZero = false): (number | null)[] {
  const out: (number | null)[] = [];
  for (let i = 0; i < 40; i += 1) {
    const reach0 = 2 + i * 2.5;
    const own = (layer: number, edgeWeight: number, reach: number): WinnerCandidate => ({
      sees: true,
      value: values.v[layer]!,
      gain: layer === 0 && deadForZero && i < 10 ? 0 : 1,
      edgeWeight,
      edgeMultiplier: edgeProfile(values.v[layer]!, reach, RMAX),
    });
    out.push(selectWinner([own(0, 0.3 + 0.01 * i, reach0), own(1, 0.5, 80)]));
  }
  return out;
}
const areaOf = (winners: (number | null)[]): number => winners.filter((winner) => winner === 0).length;

describe('addToActiveLayersForClaim', () => {
  it('mask-mode R6 moving right raises the active layer and moving left lowers it, through the same drag coordinate as colour', () => {
    expect(addToActiveLayersForClaim(neutral(), ONLY_FIRST, 0.2).v[0]).toBeCloseTo(0.7, 12);
    expect(addToActiveLayersForClaim(neutral(), ONLY_FIRST, -0.2).v[0]).toBeCloseTo(0.3, 12);
    expect(addToActiveLayersForClaim({ v: [0.9, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.04).v[0]).toBeCloseTo(0.91, 12);
  });

  it('mask-mode R6 the area the layer wins never shrinks as its value rises, and jumps to everything it sees at 0.95', () => {
    let previous = -1;
    let area = 0;
    for (let value = 0.5; value <= 1.0001; value += 0.01) {
      const values: LayerValues = { v: [Math.min(1, value), 0.5, 0.5, 0.5, 0.5, 0.5] };
      area = areaOf(winnersOf(values));
      expect(area).toBeGreaterThanOrEqual(previous);
      previous = area;
    }
    expect(areaOf(winnersOf({ v: [CLAIM_VALUE - 0.01, 0.5, 0.5, 0.5, 0.5, 0.5] }))).toBeLessThan(40);
    expect(areaOf(winnersOf({ v: [CLAIM_VALUE, 0.5, 0.5, 0.5, 0.5, 0.5] }))).toBe(40);
  });

  it('mask-mode R6 at 0.95 and above every other layer is held below the claim value, so two layers never both claim', () => {
    const after = addToActiveLayersForClaim({ v: [0.94, 0.97, 0.99, 0.6, 0.5, 0.5] }, ONLY_FIRST, 0.04);
    expect(after.v[0]).toBeCloseTo(0.95, 12);
    expect(after.v.slice(1)).toEqual([0.97, 0.99, 0.6, 0.5, 0.5].map((value) => Math.min(value, CLAIM_HOLD_VALUE)));
    const claiming = addToActiveLayersForClaim({ v: [0.9, 0.97, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.3);
    expect(claiming.v[0]).toBeGreaterThanOrEqual(CLAIM_VALUE);
    expect(claiming.v[1]).toBeLessThan(CLAIM_VALUE);
    expect(claiming.v[1]).toBe(CLAIM_HOLD_VALUE);
  });

  it('mask-mode R6 below the claim value nothing else is held (a lower layer keeps its value)', () => {
    const after = addToActiveLayersForClaim({ v: [0.5, 0.97, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.1);
    expect(after.v[1]).toBe(0.97); // not claiming yet; the held rule starts when the active layer claims
  });

  it('mask-mode R6 a brush-dead layer stays out even at value 0.95 and above', () => {
    const winners = winnersOf({ v: [1, 0.5, 0.5, 0.5, 0.5, 0.5] }, true);
    expect(winners.slice(0, 10).every((winner) => winner === 1)).toBe(true);
    expect(winners.slice(10).every((winner) => winner === 0)).toBe(true);
  });

  it('mask-mode R6 lowering the value gives the area back by the same rule', () => {
    const high = areaOf(winnersOf({ v: [0.99, 0.5, 0.5, 0.5, 0.5, 0.5] }));
    const lowered = addToActiveLayersForClaim({ v: [0.99, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, -0.5);
    expect(areaOf(winnersOf(lowered))).toBeLessThan(high);
  });

  it('mask-mode R6 the input is not changed', () => {
    const before = neutral();
    addToActiveLayersForClaim(before, ONLY_FIRST, 0.3);
    expect(before.v).toEqual(neutral().v);
  });
});

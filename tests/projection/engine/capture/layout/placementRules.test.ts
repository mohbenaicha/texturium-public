import { describe, expect, it } from 'vitest';
import { PLACEMENT_RULES } from '../../../../../src/projection/engine/capture/layout/placementRules';

const [bestShort, bestLong, smallestArea, lowestLeftmost] = PLACEMENT_RULES;
const item = { w: 100, h: 200 };

describe('PLACEMENT_RULES', () => {
  it('TestR49_the_four_rules_come_in_the_order_the_spec_lists_them', () => {
    expect(PLACEMENT_RULES.map((rule) => rule.name)).toEqual(['best-short-side', 'best-long-side', 'smallest-free-slot', 'lowest-leftmost']);
  });

  it('TestR49_best_short_side_prefers_the_slot_with_the_smaller_short_leftover', () => {
    const tight = { x: 0, y: 0, w: 110, h: 400 }; // leftovers 10 and 200
    const loose = { x: 0, y: 0, w: 150, h: 300 }; // leftovers 50 and 100
    expect(bestShort!.score(tight, item)).toBeLessThan(bestShort!.score(loose, item));
  });

  it('TestR49_best_short_side_scores_a_short_side_tie_equally_so_y_then_x_decide', () => {
    const a = { x: 0, y: 0, w: 110, h: 250 }; // 10 and 50
    const b = { x: 0, y: 0, w: 110, h: 400 }; // 10 and 200
    expect(bestShort!.score(a, item)).toBe(bestShort!.score(b, item));
  });

  it('TestR49_best_long_side_prefers_the_slot_with_the_smaller_long_leftover', () => {
    const tight = { x: 0, y: 0, w: 300, h: 210 }; // leftovers 200 and 10, long 200
    const loose = { x: 0, y: 0, w: 150, h: 400 }; // leftovers 50 and 200, long 200
    const tighter = { x: 0, y: 0, w: 160, h: 260 }; // leftovers 60 and 60, long 60
    expect(bestLong!.score(tighter, item)).toBeLessThan(bestLong!.score(tight, item));
    expect(bestLong!.score(tight, item)).toBe(bestLong!.score(loose, item)); // a long side tie is left to y then x
  });

  it('TestR49_smallest_free_slot_prefers_the_slot_with_the_smaller_area', () => {
    expect(smallestArea!.score({ x: 0, y: 0, w: 120, h: 220 }, item)).toBeLessThan(smallestArea!.score({ x: 0, y: 0, w: 500, h: 500 }, item));
  });

  it('TestR49_lowest_leftmost_prefers_the_smaller_y_then_the_smaller_x', () => {
    const slot = (x: number, y: number) => ({ x, y, w: 500, h: 500 });
    expect(lowestLeftmost!.score(slot(900, 0), item)).toBeLessThan(lowestLeftmost!.score(slot(0, 1), item));
    expect(lowestLeftmost!.score(slot(10, 5), item)).toBeLessThan(lowestLeftmost!.score(slot(20, 5), item));
  });
});

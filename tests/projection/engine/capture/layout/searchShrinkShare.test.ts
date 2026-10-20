import { describe, expect, it } from 'vitest';
import { searchShrinkShare } from '../../../../../src/projection/engine/capture/layout/searchShrinkShare';

describe('searchShrinkShare', () => {
  it('TestR49_zero_is_used_when_everything_fits_at_full_size', () => {
    const asked: number[] = [];
    expect(searchShrinkShare((s) => (asked.push(s), true), 8)).toBe(0);
    expect(asked).toEqual([0]);
  });

  it('TestR49_nothing_is_returned_when_the_tiles_do_not_fit_even_at_full_shrink', () => {
    const asked: number[] = [];
    expect(searchShrinkShare((s) => (asked.push(s), false), 8)).toBeNull();
    expect(asked).toEqual([0, 1]);
  });

  it('TestR49_bisection_returns_the_smallest_feasible_share_it_visited', () => {
    const found = searchShrinkShare((s) => s >= 0.3, 8)!;
    expect(found).toBeGreaterThanOrEqual(0.3);
    expect(found).toBeLessThan(0.3 + 1 / 256 + 1e-12);
  });

  it('TestR49_the_result_always_fits_even_when_the_feasible_shares_are_not_one_range', () => {
    const fits = (s: number) => s >= 0.9 || (s > 0.45 && s < 0.55) || (s > 0.1 && s < 0.2);
    const found = searchShrinkShare(fits, 8)!;
    expect(fits(found)).toBe(true);
  });

  it('TestR49_it_asks_at_most_steps_plus_two_times', () => {
    let calls = 0;
    searchShrinkShare((s) => (calls += 1, s >= 0.61), 8);
    expect(calls).toBeLessThanOrEqual(10);
  });

  it('TestR49_the_same_function_gives_the_same_share', () => {
    expect(searchShrinkShare((s) => s >= 0.42, 8)).toBe(searchShrinkShare((s) => s >= 0.42, 8));
  });
});

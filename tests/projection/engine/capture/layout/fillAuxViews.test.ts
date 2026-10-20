import { describe, expect, it } from 'vitest';
import { fillAuxViews, type FillView } from '../../../../../src/projection/engine/capture/layout/fillAuxViews';

// A stand-in packer: the views fit while the sum of their squares stays within a budget.
const budgetFits = (budget: number) => (views: readonly FillView[]) => views.reduce((sum, view) => sum + view.sidePx * view.sidePx, 0) <= budget;

describe('fillAuxViews', () => {
  it('TestR50_each_extra_view_gets_the_largest_side_that_fits_in_pick_order', () => {
    const result = fillAuxViews([10, 11], 10, 100, 12, budgetFits(100 * 100 + 50 * 50));
    expect(result.placed).toEqual([
      { index: 10, sidePx: 100 },
      { index: 11, sidePx: 50 },
    ]);
    expect(result.unplaced).toEqual([]);
  });

  it('TestR50_an_extra_view_that_does_not_fit_even_at_the_smallest_side_is_unplaced_and_the_next_is_still_tried', () => {
    // Views 4 and 6 fit at the minimum side; 5 would need more room than is left only when it is larger than 20 (a stand-in packer keyed by index).
    const fits = (views: readonly FillView[]) => views.every((view) => view.index !== 5) && budgetFits(30 * 30 + 20 * 20)(views);
    const result = fillAuxViews([4, 5, 6], 20, 30, 10, fits);
    expect(result.unplaced).toEqual([5]);
    expect(result.placed.map((view) => view.index)).toEqual([4, 6]);
  });

  it('TestR50_a_placed_view_keeps_its_side_and_a_later_view_takes_what_is_left', () => {
    // Budget 2500: the first view takes the cap (40, area 1600), so the second can only have side 30 (1600 + 900).
    const result = fillAuxViews([1, 2], 10, 40, 8, budgetFits(2500));
    expect(result.placed).toEqual([
      { index: 1, sidePx: 40 },
      { index: 2, sidePx: 30 },
    ]);
  });

  it('TestR50_no_extra_views_places_nothing', () => {
    expect(fillAuxViews([], 10, 40, 8, budgetFits(0))).toEqual({ placed: [], unplaced: [] });
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT_POLICY, dropLastSelected, scaleToAppointedArea, shrinkByTolerance } from '../../../../../src/projection/engine/capture/layout/layoutPolicy';

const input = (trimWidthPx: number, trimHeightPx: number, squarePx = 1105, atlasPx = 2048) => ({ atlasPx, gapPx: 8, squarePx, trimWidthPx, trimHeightPx });

describe('DEFAULT_LAYOUT_POLICY', () => {
  it('TestR49_weights_are_front_right_back_left_top_bottom', () => {
    expect(DEFAULT_LAYOUT_POLICY.coreWeights).toEqual([0.54, 0.32, 0.43, 0.32, 0.22, 0.22]);
  });

  it('TestR49_tolerances_are_ten_percent_for_front_back_top_and_fifteen_for_left_right_bottom', () => {
    expect(DEFAULT_LAYOUT_POLICY.coreTolerances).toEqual([0.1, 0.15, 0.1, 0.15, 0.1, 0.15]);
  });

  it('TestR49_gap_is_atlas_over_256_and_at_least_one', () => {
    expect([1024, 2048, 4096].map((px) => DEFAULT_LAYOUT_POLICY.gapPx(px))).toEqual([4, 8, 16]);
    expect(DEFAULT_LAYOUT_POLICY.gapPx(100)).toBe(1);
  });

  it('TestR49_aux_side_range_is_seven_to_twenty_two_percent_of_the_atlas', () => {
    expect(DEFAULT_LAYOUT_POLICY.auxSideRange).toEqual({ minShare: 0.07, maxShare: 0.22 });
  });

  it('TestR49_trim_growth_is_one_percent_of_the_weight_square', () => {
    expect(DEFAULT_LAYOUT_POLICY.trimGrowthShare).toBe(0.01);
  });

  it('TestR49_the_shrink_search_takes_eight_bisection_steps', () => {
    expect(DEFAULT_LAYOUT_POLICY.shrinkSearchSteps).toBe(8);
  });
});

describe('scaleToAppointedArea', () => {
  it('TestR49_a_full_square_trim_needs_no_scale_up', () => {
    expect(scaleToAppointedArea(input(1105, 1105))).toBe(1);
  });

  it('TestR49_a_half_wide_trim_scales_by_the_square_root_of_two', () => {
    expect(scaleToAppointedArea(input(552.5, 1105))).toBeCloseTo(Math.SQRT2, 6);
  });

  it('TestR49_a_very_thin_trim_is_capped_so_the_tile_fits_in_the_atlas_minus_two_gaps_and_two_pixels', () => {
    const k = scaleToAppointedArea(input(100, 1105));
    expect(k).toBeCloseTo((2048 - 2 * 8 - 2) / 1105, 9);
    expect(k * 1105).toBeLessThanOrEqual(2048 - 2 * 8 - 2 + 1e-9);
  });

  it('TestR49_the_square_itself_never_grows_past_the_atlas_side', () => {
    // n = 1500 with a short wide trim: the tile cap would allow 2030/1500 = 1.353, the square cap S/n = 1.365 is looser here,
    // so the tile cap binds; with a taller trim the square cap binds first.
    const k = scaleToAppointedArea(input(200, 300, 1500));
    expect(k * 1500).toBeLessThanOrEqual(2048 + 1e-9);
  });

  it('TestR49_the_factor_is_never_below_one_even_when_the_trim_is_larger_than_the_square', () => {
    expect(scaleToAppointedArea(input(1200, 1200))).toBe(1);
  });
});

describe('shrinkByTolerance', () => {
  it('TestR49_shrink_share_zero_keeps_the_full_factor', () => {
    expect(shrinkByTolerance(1.4, 0, 0.1)).toBeCloseTo(1.4, 12);
  });

  it('TestR49_shrink_share_one_takes_the_whole_tolerance_off', () => {
    expect(shrinkByTolerance(1.4, 1, 0.1)).toBeCloseTo(1.26, 12);
  });

  it('TestR49_the_factor_may_fall_below_one_by_at_most_the_tolerance', () => {
    expect(shrinkByTolerance(1, 1, 0.15)).toBeCloseTo(0.85, 12);
  });
});

describe('dropLastSelected', () => {
  it('TestR49_drops_the_last_aux_view_of_the_selection_order', () => {
    expect(dropLastSelected([0, 1, 2, 3])).toEqual([0, 1, 2]);
  });

  it('TestR49_an_empty_list_stays_empty', () => {
    expect(dropLastSelected([])).toEqual([]);
  });
});

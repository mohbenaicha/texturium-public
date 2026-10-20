import { describe, expect, it } from 'vitest';
import {
  computeFullScaleFactors,
  computeSquareSides,
  computeTileRect,
  computeWeightSquarePx,
  snapTrimToGrid,
} from '../../../../../src/projection/engine/capture/layout/computeScaleUp';
import { DEFAULT_LAYOUT_POLICY } from '../../../../../src/projection/engine/capture/layout/layoutPolicy';

const full = { x: 0, y: 0, w: 1, h: 1 };

describe('computeWeightSquarePx', () => {
  it('TestR49_the_weight_square_is_floor_of_weight_times_the_atlas_side', () => {
    expect([0.54, 0.32, 0.43, 0.22].map((w) => computeWeightSquarePx(w, 2048))).toEqual([1105, 655, 880, 450]);
  });
});

describe('snapTrimToGrid', () => {
  it('TestR4_the_trim_is_snapped_to_whole_pixels_and_grown_by_one_percent', () => {
    // n = 1000: the silhouette covers x 200..600 and y 100..700; growth is max(ceil(10), gap 8) = 10 pixels.
    const trim = snapTrimToGrid({ x: 0.2, y: 0.1, w: 0.4, h: 0.6 }, 1000, 8, 0.01);
    expect(trim.x).toBeCloseTo(0.19, 9);
    expect(trim.y).toBeCloseTo(0.09, 9);
    expect(trim.w).toBeCloseTo(0.42, 9);
    expect(trim.h).toBeCloseTo(0.62, 9);
  });

  it('TestR4_the_gap_is_the_growth_floor_when_one_percent_is_smaller', () => {
    // n = 400: one percent is 4 pixels, the gap is 8, so the trim grows by 8.
    const trim = snapTrimToGrid({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, 400, 8, 0.01);
    expect(trim.x * 400).toBeCloseTo(92, 6);
    expect((trim.x + trim.w) * 400).toBeCloseTo(308, 6);
  });

  it('TestR4_the_trim_is_clamped_to_the_square', () => {
    const trim = snapTrimToGrid({ x: 0, y: 0.02, w: 1, h: 0.98 }, 1000, 8, 0.01);
    expect(trim).toEqual({ x: 0, y: 0.01, w: 1, h: 0.99 });
  });

  it('TestR4_the_start_rounds_down_and_the_end_rounds_up_to_the_pixel_grid', () => {
    // 0.2005 * 1000 = 200.5 -> 200 (start); (0.2005 + 0.4) * 1000 = 600.5 -> 601 (end); then growth 10.
    const trim = snapTrimToGrid({ x: 0.2005, y: 0.3, w: 0.4, h: 0.3 }, 1000, 8, 0.01);
    expect(trim.x * 1000).toBeCloseTo(190, 6);
    expect((trim.x + trim.w) * 1000).toBeCloseTo(611, 6);
  });
});

describe('computeFullScaleFactors', () => {
  it('TestR49_full_square_trims_give_factor_one_for_all_six_views', () => {
    expect(computeFullScaleFactors(Array(6).fill(full), 2048, DEFAULT_LAYOUT_POLICY)).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('TestR49_each_view_uses_its_own_weight_square_and_trim', () => {
    const half = { x: 0.25, y: 0, w: 0.5, h: 1 };
    const factors = computeFullScaleFactors([half, full, half, full, full, full], 2048, DEFAULT_LAYOUT_POLICY);
    expect(factors[0]).toBeCloseTo(Math.SQRT2, 2);
    expect(factors[1]).toBe(1);
    expect(factors[2]).toBeCloseTo(Math.SQRT2, 2);
  });
});

describe('computeSquareSides', () => {
  it('TestR49_the_square_side_is_the_rounded_weight_square_times_the_factor', () => {
    const sides = computeSquareSides([1.4, 1, 1, 1, 1, 1], 0, 2048, DEFAULT_LAYOUT_POLICY);
    expect(sides[0]).toBe(Math.round(1105 * 1.4));
    expect(sides[1]).toBe(655);
  });

  it('TestR49_shrink_share_one_takes_the_per_view_tolerance_off_each_view', () => {
    const sides = computeSquareSides([1.4, 1.4, 1.4, 1.4, 1.4, 1.4], 1, 2048, DEFAULT_LAYOUT_POLICY);
    expect(sides).toEqual([
      Math.round(1105 * 1.4 * 0.9),
      Math.round(655 * 1.4 * 0.85),
      Math.round(880 * 1.4 * 0.9),
      Math.round(655 * 1.4 * 0.85),
      Math.round(450 * 1.4 * 0.9),
      Math.round(450 * 1.4 * 0.85),
    ]);
  });
});

describe('computeTileRect', () => {
  it('TestR49_the_tile_is_the_trim_on_the_square_pixel_grid', () => {
    expect(computeTileRect({ x: 0.25, y: 0.1, w: 0.5, h: 0.8 }, 1000)).toEqual({ x: 250, y: 100, w: 500, h: 800 });
  });

  it('TestR49_the_start_rounds_down_and_the_end_rounds_up', () => {
    // N = 999: x 249.75 -> 249, end 749.25 -> 750.
    expect(computeTileRect({ x: 0.25, y: 0, w: 0.5, h: 1 }, 999)).toEqual({ x: 249, y: 0, w: 501, h: 999 });
  });

  it('TestR49_float_noise_does_not_add_a_pixel', () => {
    // 0.1 + 0.2 is 0.30000000000000004; times 1000 that must still end at 300, not 301.
    expect(computeTileRect({ x: 0.1, y: 0, w: 0.2, h: 1 }, 1000)).toEqual({ x: 100, y: 0, w: 200, h: 1000 });
  });

  it('TestR49_the_tile_stays_inside_the_square', () => {
    const tile = computeTileRect({ x: 0, y: 0, w: 1, h: 1 }, 777);
    expect(tile).toEqual({ x: 0, y: 0, w: 777, h: 777 });
  });
});

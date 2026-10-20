import { describe, expect, it } from 'vitest';
import { computeTileDestination } from '../../../../src/projection/engine/reproject/computeTileDestination';
import { computeColorSizePx } from '../../../../src/projection/engine/reproject/reprojectParams';

describe('computeTileDestination', () => {
  it('TestR49_a_full_trim_fills_the_whole_target', () => {
    expect(computeTileDestination({ x: 0, y: 0, w: 1, h: 1 }, 800, 800)).toEqual({ x: 0, y: 0, w: 800, h: 800 });
  });

  it('TestR49_the_tile_sits_at_its_trim_offset_on_the_square_grid_when_the_target_is_the_square', () => {
    expect(computeTileDestination({ x: 0.25, y: 0.1, w: 0.5, h: 0.8 }, 400, 400)).toEqual({ x: 100, y: 40, w: 200, h: 320 });
  });

  it('TestR49_the_destination_scales_by_target_over_square', () => {
    // The same tile padded into a layer twice as large: offsets and sides double.
    expect(computeTileDestination({ x: 0.25, y: 0.1, w: 0.5, h: 0.8 }, 400, 800)).toEqual({ x: 200, y: 80, w: 400, h: 640 });
  });

  it('TestR49_a_trim_off_the_pixel_grid_is_snapped_outward_before_scaling', () => {
    // 0.333 * 100 = 33.3 starts at 33; (0.333 + 0.333) * 100 = 66.6 ends at 67.
    expect(computeTileDestination({ x: 0.333, y: 0, w: 0.333, h: 1 }, 100, 100)).toEqual({ x: 33, y: 0, w: 34, h: 100 });
  });

  it('TestR49_the_destination_is_exact_not_rounded_to_whole_layer_pixels', () => {
    // Square 655 in a layer of 1105: the tile (65..393, 131..459) lands at 65 * 1105 / 655 = 109.656 and is 328 * 1105 / 655 = 553.344 wide.
    const rect = computeTileDestination({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 }, 655, 1105);
    expect(rect.x).toBeCloseTo((65 * 1105) / 655, 9);
    expect(rect.w).toBeCloseTo((328 * 1105) / 655, 9);
    expect(rect.y).toBeCloseTo((131 * 1105) / 655, 9);
    expect(rect.h).toBeCloseTo((328 * 1105) / 655, 9);
  });

  it('TestR49_the_destination_stays_inside_the_target', () => {
    const rect = computeTileDestination({ x: 0.9, y: 0.9, w: 0.1, h: 0.1 }, 333, 1000);
    expect(rect.x + rect.w).toBeLessThanOrEqual(1000);
    expect(rect.y + rect.h).toBeLessThanOrEqual(1000);
  });
});

describe('computeColorSizePx', () => {
  it('TestR49_the_colour_layer_side_is_the_largest_core_square_side', () => {
    expect(computeColorSizePx([1105, 655, 880, 655, 450, 450, 218, 218])).toBe(1105);
  });

  it('TestR49_aux_squares_do_not_count', () => {
    expect(computeColorSizePx([300, 200, 100, 100, 100, 100, 900])).toBe(300);
  });
});

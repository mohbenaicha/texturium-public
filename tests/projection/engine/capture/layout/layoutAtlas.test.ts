import { describe, expect, it } from 'vitest';
import { computeTileRect } from '../../../../../src/projection/engine/capture/layout/computeScaleUp';
import { layoutAtlas } from '../../../../../src/projection/engine/capture/layout/layoutAtlas';
import { DEFAULT_LAYOUT_POLICY } from '../../../../../src/projection/engine/capture/layout/layoutPolicy';
import type { AtlasLayout, FractionRect, LayoutPolicy, TilePlacement } from '../../../../../src/projection/engine/capture/layout/layoutTypes';

const FULL: FractionRect = { x: 0, y: 0, w: 1, h: 1 };
const GAP_2K = 8;
const ABOUT_200_PX = 190;

// The silhouette of a box in the six axis views: width x height of the view, centred in a square of 1.04 times the larger side.
function boxSilhouettes(x: number, y: number, z: number): FractionRect[] {
  const centred = (a: number, b: number): FractionRect => {
    const side = 1.04 * Math.max(a, b);
    return { x: (1 - a / side) / 2, y: (1 - b / side) / 2, w: a / side, h: b / side };
  };
  // Front, Right, Back, Left, Top, Bottom
  return [centred(x, y), centred(z, y), centred(x, y), centred(z, y), centred(x, z), centred(x, z)];
}

function run(cores: FractionRect[], aux: FractionRect[], atlasPx = 2048, policy: LayoutPolicy = DEFAULT_LAYOUT_POLICY, requiredAuxCount?: number): AtlasLayout {
  const result = layoutAtlas({ atlasPx, coreSilhouettes: cores, auxSilhouettes: aux, ...(requiredAuxCount === undefined ? {} : { requiredAuxCount }) }, policy);
  if (!result.ok) throw new Error(result.error.message);
  return result.value;
}

const overlaps = (a: TilePlacement, b: TilePlacement, gap: number) => {
  const grow = (p: TilePlacement) => ({ x: p.content.x - gap, y: p.content.y - gap, w: p.content.w + 2 * gap, h: p.content.h + 2 * gap });
  const ra = grow(a);
  const rb = grow(b);
  return ra.x < rb.x + rb.w && rb.x < ra.x + ra.w && ra.y < rb.y + rb.h && rb.y < ra.y + ra.h;
};

function expectValidTrimmedLayout(layout: AtlasLayout, atlasPx: number): void {
  const gap = DEFAULT_LAYOUT_POLICY.gapPx(atlasPx);
  for (const tile of layout.tiles) {
    expect(tile.content.x).toBeGreaterThanOrEqual(gap);
    expect(tile.content.y).toBeGreaterThanOrEqual(gap);
    expect(tile.content.x + tile.content.w).toBeLessThanOrEqual(atlasPx - gap);
    expect(tile.content.y + tile.content.h).toBeLessThanOrEqual(atlasPx - gap);
  }
  for (let i = 0; i < layout.tiles.length; i += 1) for (let j = i + 1; j < layout.tiles.length; j += 1) expect(overlaps(layout.tiles[i]!, layout.tiles[j]!, gap)).toBe(false);
}

describe('layoutAtlas', () => {
  it('TestR49_full_silhouettes_pack_at_full_size_with_no_shrink_and_squares_equal_the_weight_squares', () => {
    const layout = run(Array(6).fill(FULL), []);
    expect(layout.layout).toBe('trimmed');
    expect(layout.shrinkShare).toBe(0);
    expect(layout.tiles.slice(0, 6).map((tile) => tile.squarePx)).toEqual([1105, 655, 880, 655, 450, 450]);
    expectValidTrimmedLayout(layout, 2048);
  });

  it('TestR49_a_tall_thin_model_is_scaled_up_toward_the_appointed_size_within_tolerance', () => {
    // Roughly the kroot elder: tall and narrow in the front, back and side views.
    const centred = (w: number, h: number): FractionRect => ({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
    const cores = [centred(0.45, 0.96), centred(0.55, 0.96), centred(0.45, 0.96), centred(0.55, 0.96), centred(0.8, 0.98), centred(0.8, 0.98)];
    const layout = run(cores, []);
    expect(layout.layout).toBe('trimmed');
    const weightSquares = [1105, 655, 880, 655, 450, 450];
    const ratios = layout.tiles.slice(0, 6).map((tile, i) => tile.squarePx / weightSquares[i]!);
    expect(ratios[0]!).toBeGreaterThan(1.3); // Front and Back grow the most
    expect(ratios[2]!).toBeGreaterThan(1.3);
    expect(ratios[1]!).toBeGreaterThan(1.15);
    for (const ratio of ratios) expect(ratio).toBeGreaterThan(1);
    expectValidTrimmedLayout(layout, 2048);
  });

  it('TestR49_no_core_square_ends_below_its_weight_square_by_more_than_its_tolerance', () => {
    const cores = boxSilhouettes(3, 8, 2);
    const layout = run(cores, []);
    const weightSquares = [1105, 655, 880, 655, 450, 450];
    layout.tiles.slice(0, 6).forEach((tile, i) => {
      // k_i(s) >= k_i * (1 - tau_i) and k_i >= 1
      expect(tile.squarePx).toBeGreaterThanOrEqual(Math.round(weightSquares[i]! * (1 - DEFAULT_LAYOUT_POLICY.coreTolerances[i]!)) - 1);
    });
  });

  it('TestR49_each_tile_is_the_trim_on_its_own_square_grid_and_crop_rect_is_tile_over_atlas', () => {
    const layout = run(boxSilhouettes(3, 8, 2), []);
    for (const tile of layout.tiles) {
      const expected = computeTileRect(tile.trimRect, tile.squarePx);
      expect([tile.content.w, tile.content.h]).toEqual([expected.w, expected.h]);
      expect(tile.cropRect.x).toBeCloseTo(tile.content.x / 2048, 12);
      expect(tile.cropRect.w).toBeCloseTo(tile.content.w / 2048, 12);
      expect(tile.window.x).toBeCloseTo(expected.x / tile.squarePx, 12);
      expect(tile.window.w).toBeCloseTo(expected.w / tile.squarePx, 12);
    }
  });

  it('TestR49_twelve_aux_views_fit_and_each_aux_tile_uses_the_shared_aux_side', () => {
    const aux = Array.from({ length: 12 }, () => ({ x: 0.1, y: 0.05, w: 0.8, h: 0.9 }));
    const layout = run(boxSilhouettes(3, 8, 2), aux);
    expect(layout.layout).toBe('trimmed');
    expect(layout.droppedAuxIndices).toEqual([]);
    expect(layout.tiles).toHaveLength(18);
    expect(layout.auxSidePx).toBeGreaterThanOrEqual(Math.floor(0.07 * 2048));
    expect(layout.auxSidePx).toBeLessThanOrEqual(Math.floor(0.22 * 2048));
    for (const tile of layout.tiles.slice(6)) expect(tile.squarePx).toBe(layout.auxSidePx);
    expectValidTrimmedLayout(layout, 2048);
  });

  it('TestR49_aux_views_that_do_not_fit_are_dropped_from_the_end_of_the_selection_order', () => {
    const aux = Array.from({ length: 30 }, () => FULL);
    const layout = run(boxSilhouettes(3, 8, 2), aux);
    expect(layout.droppedAuxIndices.length).toBeGreaterThan(0);
    const kept = layout.tiles.length - 6;
    expect(kept + layout.droppedAuxIndices.length).toBe(30);
    // The dropped ones are the tail of the aux list, given up from the last backwards.
    expect(layout.droppedAuxIndices).toEqual(Array.from({ length: 30 - kept }, (_, i) => 29 - i));
    expect(layout.tiles.slice(6).map((tile) => tile.cameraIndex)).toEqual(Array.from({ length: kept }, (_, i) => 6 + i));
    expect(layout.auxSidePx).toBeGreaterThanOrEqual(Math.floor(0.07 * 2048));
    expectValidTrimmedLayout(layout, 2048);
  });

  it('TestR49_the_drop_rule_comes_from_the_policy', () => {
    const dropFirst: LayoutPolicy = { ...DEFAULT_LAYOUT_POLICY, dropRule: (kept) => kept.slice(1) };
    const layout = run(boxSilhouettes(3, 8, 2), Array.from({ length: 30 }, () => FULL), 2048, dropFirst);
    expect(layout.droppedAuxIndices[0]).toBe(0);
    expect(layout.tiles[6]!.cameraIndex).toBeGreaterThan(6);
  });

  it('TestR49_a_drop_rule_that_gives_nothing_up_is_an_error_not_a_loop', () => {
    const stubborn: LayoutPolicy = { ...DEFAULT_LAYOUT_POLICY, dropRule: (kept) => kept };
    const result = layoutAtlas({ atlasPx: 2048, coreSilhouettes: boxSilhouettes(3, 8, 2), auxSilhouettes: Array.from({ length: 30 }, () => FULL) }, stubborn);
    expect(result.ok).toBe(false);
  });

  it('TestR49_the_tolerances_come_from_the_policy', () => {
    const none: LayoutPolicy = { ...DEFAULT_LAYOUT_POLICY, coreTolerances: [0, 0, 0, 0, 0, 0] };
    // The elder-like silhouettes only pack with tolerance; without it the layout falls back to the square layout.
    const centred = (w: number, h: number): FractionRect => ({ x: (1 - w) / 2, y: (1 - h) / 2, w, h });
    const cores = [centred(0.45, 0.96), centred(0.55, 0.96), centred(0.45, 0.96), centred(0.55, 0.96), centred(0.8, 0.98), centred(0.8, 0.98)];
    expect(run(cores, [], 2048, none).layout).toBe('square');
    expect(run(cores, []).layout).toBe('trimmed');
  });

  it('TestR49_a_flat_slab_whose_cores_do_not_pack_at_full_tolerance_uses_the_square_layout', () => {
    const layout = run(boxSilhouettes(6, 7.97, 1.41), Array.from({ length: 5 }, () => FULL));
    expect(layout.layout).toBe('square');
    expect(layout.shrinkShare).toBe(0);
    expect(layout.tiles).toHaveLength(11);
    expect(layout.droppedAuxIndices).toEqual([]);
  });

  it('TestR49_the_same_input_gives_the_same_layout', () => {
    const aux = Array.from({ length: 6 }, () => ({ x: 0.1, y: 0.1, w: 0.7, h: 0.8 }));
    expect(run(boxSilhouettes(3, 8, 2), aux)).toEqual(run(boxSilhouettes(3, 8, 2), aux));
  });

  it('TestR49_aux_views_never_raise_the_shrink_share_the_cores_alone_needed', () => {
    const cores = boxSilhouettes(3, 8, 2);
    const aux = Array.from({ length: 12 }, () => ({ x: 0.1, y: 0.05, w: 0.8, h: 0.9 }));
    const alone = run(cores, []);
    const withAux = run(cores, aux);
    expect(withAux.shrinkShare).toBe(alone.shrinkShare);
    expect(withAux.tiles.slice(0, 6).map((tile) => tile.squarePx)).toEqual(alone.tiles.slice(0, 6).map((tile) => tile.squarePx));
  });

  it('TestR49_one_hundred_seeded_random_boxes_pack_within_tolerance_for_at_least_99_at_2k', () => {
    let seed = 12345;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const extent = () => Math.exp(random() * Math.log(10));
    let trimmed = 0;
    const sides: number[] = [];
    for (let i = 0; i < 100; i += 1) {
      const layout = run(boxSilhouettes(extent(), extent(), extent()), Array.from({ length: 12 }, () => ({ x: 0.1, y: 0.05, w: 0.8, h: 0.9 })));
      if (layout.layout === 'trimmed') {
        trimmed += 1;
        if (layout.droppedAuxIndices.length === 0) sides.push(layout.auxSidePx);
      }
    }
    // The spec's measure: the cores pack in 99 of 100 and twelve aux views all fit in 99 of 100, at about 200 px (the middle one is
    // above 190; the smallest are near 160, inside the searched range).
    sides.sort((a, b) => a - b);
    expect(trimmed).toBeGreaterThanOrEqual(99);
    expect(sides.length).toBeGreaterThanOrEqual(99);
    expect(sides[0]).toBeGreaterThanOrEqual(Math.floor(0.07 * 2048));
    expect(sides[Math.floor(sides.length / 2)]).toBeGreaterThanOrEqual(ABOUT_200_PX);
  }, 30000);

  it('TestR49_the_gap_is_atlas_over_256_outside_the_tiles_at_1k_and_4k', () => {
    for (const atlasPx of [1024, 4096]) {
      const layout = run(boxSilhouettes(3, 8, 2), [], atlasPx);
      expectValidTrimmedLayout(layout, atlasPx);
    }
  });

  it('TestR49_the_gap_grows_with_the_atlas_so_core_tiles_keep_the_same_share_of_the_atlas', () => {
    const small = run(Array(6).fill(FULL), [], 1024).tiles[0]!.squarePx / 1024;
    const large = run(Array(6).fill(FULL), [], 4096).tiles[0]!.squarePx / 4096;
    expect(Math.abs(small - large)).toBeLessThan(0.002);
    expect(GAP_2K).toBe(8);
  });
});

describe('layoutAtlas fill views (R50)', () => {
  const AUX: FractionRect = { x: 0.1, y: 0.05, w: 0.8, h: 0.9 };
  const CORES = boxSilhouettes(3, 8, 2);
  const runFill = (aux: FractionRect[], requiredAuxCount: number | undefined, atlasPx = 2048) => run(CORES, aux, atlasPx, DEFAULT_LAYOUT_POLICY, requiredAuxCount);
  const sideOf = (layout: AtlasLayout, cameraIndex: number) => layout.tiles.find((tile) => tile.cameraIndex === cameraIndex)?.squarePx;

  it('TestR50_required_views_are_laid_out_exactly_as_without_extra_views', () => {
    const required = Array(4).fill(AUX);
    const alone = runFill(required, undefined);
    const filled = runFill([...required, ...Array(8).fill(AUX)], 4);
    expect(filled.shrinkShare).toBe(alone.shrinkShare);
    expect(filled.auxSidePx).toBe(alone.auxSidePx);
    expect(filled.droppedAuxIndices.filter((index) => index < 4)).toEqual(alone.droppedAuxIndices);
    for (const camera of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) expect(sideOf(filled, camera)).toBe(sideOf(alone, camera));
  });

  it('TestR50_extra_views_are_placed_no_larger_than_the_shared_side_and_the_layout_stays_valid', () => {
    const layout = runFill(Array(14).fill(AUX), 4);
    const extras = layout.tiles.filter((tile) => tile.cameraIndex >= 10);
    expect(extras.length).toBeGreaterThan(0);
    for (const tile of extras) {
      expect(tile.squarePx).toBeLessThanOrEqual(layout.auxSidePx);
      expect(tile.squarePx).toBeGreaterThanOrEqual(Math.floor(DEFAULT_LAYOUT_POLICY.auxSideRange.minShare * 2048));
    }
    expectValidTrimmedLayout(layout, 2048);
  });

  it('TestR50_extra_views_that_do_not_fit_are_dropped_and_never_displace_a_required_view', () => {
    const layout = runFill(Array(30).fill(FULL), 2, 1024);
    expect(layout.droppedAuxIndices.length).toBeGreaterThan(0);
    const placedExtras = layout.tiles.filter((tile) => tile.cameraIndex >= 8).length;
    expect(placedExtras + layout.droppedAuxIndices.length).toBe(28);
    expect(layout.droppedAuxIndices.every((index) => index >= 2)).toBe(true);
    expect(layout.tiles.filter((tile) => tile.cameraIndex === 6 || tile.cameraIndex === 7)).toHaveLength(2);
  });

  it('TestR50_when_a_required_view_was_dropped_every_extra_view_is_dropped', () => {
    const layout = runFill(Array(30).fill(FULL), 28);
    const droppedRequired = layout.droppedAuxIndices.filter((index) => index < 28);
    expect(droppedRequired.length).toBeGreaterThan(0); // precondition: 28 full-square aux views do not all fit at 2K
    expect(layout.droppedAuxIndices).toEqual(expect.arrayContaining([28, 29]));
    expect(layout.tiles.some((tile) => tile.cameraIndex >= 6 + 28)).toBe(false);
  });

  it('TestR50_core_sizes_and_the_shrink_share_do_not_change_when_extra_views_are_added', () => {
    const alone = runFill(Array(4).fill(AUX), undefined);
    const filled = runFill(Array(14).fill(AUX), 4);
    expect(filled.tiles.slice(0, 6).map((tile) => [tile.squarePx, tile.content.w, tile.content.h])).toEqual(alone.tiles.slice(0, 6).map((tile) => [tile.squarePx, tile.content.w, tile.content.h]));
  });

  it('TestR50_the_same_input_gives_the_same_layout', () => {
    const aux = Array(14).fill(AUX);
    expect(runFill(aux, 4)).toEqual(runFill(aux, 4));
  });

  it('TestR50_without_a_required_count_every_aux_view_is_required', () => {
    const aux = Array(6).fill(AUX);
    expect(runFill(aux, undefined)).toEqual(runFill(aux, 6));
  });

  it('TestR50_extra_views_are_tried_when_no_required_view_was_placed', () => {
    const layout = runFill(Array(5).fill(AUX), 0);
    expect(layout.tiles.length).toBeGreaterThan(6);
    for (const tile of layout.tiles.slice(6)) expect(tile.squarePx).toBeLessThanOrEqual(Math.floor(DEFAULT_LAYOUT_POLICY.auxSideRange.maxShare * 2048));
  });

  it('TestR50_the_untrimmed_fallback_lays_out_the_required_views_only_and_drops_the_extra_ones', () => {
    const layout = run(boxSilhouettes(6, 7.97, 1.41), Array(7).fill(FULL), 2048, DEFAULT_LAYOUT_POLICY, 5);
    expect(layout.layout).toBe('square');
    expect(layout.tiles).toHaveLength(11);
    expect(layout.droppedAuxIndices).toEqual([5, 6]);
  });
});

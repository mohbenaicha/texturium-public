import { describe, expect, it } from 'vitest';
import type { TilePlacement } from '../../../../../src/projection/engine/capture/layout/layoutTypes';
import { layoutUntrimmed } from '../../../../../src/projection/engine/capture/layout/layoutUntrimmed';

const gapOf = (atlasPx: number) => Math.max(1, Math.round(atlasPx / 512));

function layout(atlasPx: number, auxCount: number): TilePlacement[] {
  const result = layoutUntrimmed(atlasPx, auxCount);
  if (!result.ok) throw new Error(result.error.message);
  return result.value.tiles;
}

// The reserved tile of a placement: the content grown by the gap that sits inside the tile in this layout.
const tileOf = (placement: TilePlacement, atlasPx: number) => {
  const gap = gapOf(atlasPx);
  return { x: placement.content.x - gap, y: placement.content.y - gap, size: placement.content.w + 2 * gap };
};

const overlaps = (a: TilePlacement, b: TilePlacement, atlasPx: number): boolean => {
  const ta = tileOf(a, atlasPx);
  const tb = tileOf(b, atlasPx);
  return ta.x < tb.x + tb.size && tb.x < ta.x + ta.size && ta.y < tb.y + tb.size && tb.y < ta.y + ta.size;
};

describe('layoutUntrimmed (the R49 fallback, the 2026-10-17 layout)', () => {
  it('TestR49_core_tile_sides_follow_the_specified_shares_of_the_atlas_side_in_layer_order', () => {
    const tiles = layout(2048, 0);
    const shares = [0.54, 0.32, 0.43, 0.32, 0.22, 0.22]; // Front, Right, Back, Left, Top, Bottom
    shares.forEach((share, layer) => expect(Math.abs(tileOf(tiles[layer]!, 2048).size - share * 2048)).toBeLessThanOrEqual(1));
  });

  it('TestR49_front_is_top_left_with_back_to_its_right_sides_below_front_top_above_bottom_in_one_column', () => {
    const [front, right, back, left, top, bottom] = layout(2048, 0).map((p) => tileOf(p, 2048)) as [ReturnType<typeof tileOf>, ReturnType<typeof tileOf>, ReturnType<typeof tileOf>, ReturnType<typeof tileOf>, ReturnType<typeof tileOf>, ReturnType<typeof tileOf>];
    expect([front.x, front.y]).toEqual([0, 0]);
    expect(back.y).toBe(0);
    expect(back.x).toBeGreaterThanOrEqual(front.x + front.size - 1);
    expect(left.y).toBeGreaterThanOrEqual(front.y + front.size - 1);
    expect(right.y).toBe(left.y);
    expect(right.x).toBeGreaterThanOrEqual(left.x + left.size - 1);
    expect(top.x).toBe(bottom.x);
    expect(bottom.y).toBeGreaterThanOrEqual(top.y + top.size - 1);
    expect(top.x).toBeGreaterThanOrEqual(right.x + right.size - 1);
  });

  it('TestR49_the_content_is_the_tile_shrunk_by_atlas_over_512_pixels_on_every_side', () => {
    for (const [atlasPx, gap] of [[1024, 2], [2048, 4], [4096, 8]] as const) {
      expect(gapOf(atlasPx)).toBe(gap);
      for (const placement of layout(atlasPx, 3)) {
        const tile = tileOf(placement, atlasPx);
        expect(placement.content.x).toBe(tile.x + gap);
        expect(placement.content.w).toBe(tile.size - 2 * gap);
        expect(placement.content.h).toBe(placement.content.w);
      }
    }
  });

  it('TestR9_crop_rects_are_normalised_from_the_top_left_stay_inside_the_atlas_and_are_square_in_pixels', () => {
    for (const placement of layout(2048, 12)) {
      const { x, y, w, h } = placement.cropRect;
      expect(x).toBeCloseTo(placement.content.x / 2048, 9);
      expect(y).toBeCloseTo(placement.content.y / 2048, 9);
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + w).toBeLessThanOrEqual(1);
      expect(y + h).toBeLessThanOrEqual(1);
      expect(w).toBeCloseTo(h, 9);
    }
  });

  it('TestR49_the_trim_and_the_window_are_the_full_square_and_an_aux_square_side_is_the_content_side', () => {
    for (const placement of layout(2048, 5)) {
      expect(placement.trimRect).toEqual({ x: 0, y: 0, w: 1, h: 1 });
      expect(placement.window).toEqual({ x: 0, y: 0, w: 1, h: 1 });
      if (placement.cameraIndex >= 6) expect(placement.squarePx).toBe(placement.content.w);
    }
  });

  it('TestR49_a_core_square_side_is_its_weight_square_n_i_in_the_fallback', () => {
    // floor(weight * 2048) for Front .54, Right .32, Back .43, Left .32, Top .22, Bottom .22.
    expect(layout(2048, 5).slice(0, 6).map((placement) => placement.squarePx)).toEqual([1105, 655, 880, 655, 450, 450]);
  });

  it('TestR9_tiles_never_overlap_and_core_tiles_are_larger_than_aux_tiles_for_0_to_30_aux_views', () => {
    for (let auxCount = 0; auxCount <= 30; auxCount += 1) {
      const tiles = layout(2048, auxCount);
      expect(tiles).toHaveLength(6 + auxCount);
      for (let i = 0; i < tiles.length; i += 1) {
        for (let j = i + 1; j < tiles.length; j += 1) expect(overlaps(tiles[i]!, tiles[j]!, 2048)).toBe(false);
      }
      const smallestCore = Math.min(...tiles.slice(0, 6).map((t) => t.content.w));
      for (const aux of tiles.slice(6)) expect(aux.content.w).toBeLessThan(smallestCore);
    }
  });

  it('TestR49_aux_tiles_are_equal_squares_at_most_0_14_of_the_atlas_and_at_least_0_07_with_30_views', () => {
    for (const auxCount of [1, 7, 8, 13, 30]) {
      const sizes = new Set(layout(2048, auxCount).slice(6).map((t) => t.content.w));
      expect(sizes.size).toBe(1);
      expect([...sizes][0]! + 2 * gapOf(2048)).toBeLessThanOrEqual(0.14 * 2048 + 1);
    }
    expect(layout(2048, 30)[6]!.content.w + 2 * gapOf(2048)).toBeGreaterThanOrEqual(0.07 * 2048 - 1);
  });

  it('TestR49_few_aux_views_get_the_largest_tile_and_more_views_shrink_the_tile', () => {
    const few = tileOf(layout(2048, 3)[6]!, 2048).size;
    const many = tileOf(layout(2048, 30)[6]!, 2048).size;
    expect(Math.abs(few - 0.14 * 2048)).toBeLessThanOrEqual(1);
    expect(many).toBeLessThan(few);
  });

  it('TestR49_every_tile_lies_inside_the_atlas', () => {
    for (const placement of layout(1024, 30)) {
      expect(placement.content.x + placement.content.w).toBeLessThanOrEqual(1024);
      expect(placement.content.y + placement.content.h).toBeLessThanOrEqual(1024);
    }
  });

  it('TestR49_more_aux_views_than_the_strips_can_hold_is_refused', () => {
    expect(layoutUntrimmed(2048, 60).ok).toBe(false);
  });

  it('TestR49_the_aux_tile_is_the_largest_whole_pixel_square_that_fits_all_views_218_px_for_14_views_at_2048', () => {
    const result = layoutUntrimmed(2048, 14);
    expect(result.ok && result.value.auxSidePx + 2 * gapOf(2048)).toBe(218);
    expect(layout(2048, 14)).toHaveLength(20);
  });

  it('TestR49_reports_the_aux_side_the_layout_kind_and_no_shrink_or_drops', () => {
    const result = layoutUntrimmed(2048, 8);
    expect(result.ok && result.value.auxSidePx).toBe(result.ok ? result.value.tiles[6]!.content.w : -1);
    expect(result.ok && result.value.layout).toBe('square');
    expect(result.ok && result.value.shrinkShare).toBe(0);
    expect(result.ok && result.value.droppedAuxIndices).toEqual([]);
  });
});

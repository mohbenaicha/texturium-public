import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYOUT_POLICY } from '../../../../../src/projection/engine/capture/layout/layoutPolicy';
import type { PixelRect, TileSize } from '../../../../../src/projection/engine/capture/layout/layoutTypes';
import { packTiles } from '../../../../../src/projection/engine/capture/layout/packTiles';

const overlaps = (a: PixelRect, b: PixelRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const six = (w: number, h: number): TileSize[] => Array.from({ length: 6 }, () => ({ w, h }));

// The tiles of the kroot elder on a 2K atlas, found by the 2026-10-19 experiment: full size (shrink share 0) does not pack
// without rotation, the tolerance sizes (shrink share about 0.53) do.
const ELDER_FULL: TileSize[] = [{ w: 761, h: 1606 }, { w: 498, h: 862 }, { w: 606, h: 1278 }, { w: 498, h: 862 }, { w: 408, h: 496 }, { w: 408, h: 496 }];
const ELDER_TOLERANCE: TileSize[] = [{ w: 741, h: 1563 }, { w: 471, h: 817 }, { w: 590, h: 1244 }, { w: 471, h: 817 }, { w: 386, h: 470 }, { w: 386, h: 470 }];

describe('packTiles', () => {
  it('TestR49_small_tiles_pack_with_the_first_order_and_the_first_rule', () => {
    const packing = packTiles(six(100, 100), [], 8, 1000, DEFAULT_LAYOUT_POLICY)!;
    expect(packing).not.toBeNull();
    expect(packing.orderIndex).toBe(0);
    expect(packing.ruleName).toBe('best-short-side');
  });

  it('TestR49_the_returned_rectangles_are_the_tiles_inset_by_the_gap', () => {
    const packing = packTiles(six(100, 100), [], 8, 1000, DEFAULT_LAYOUT_POLICY)!;
    expect(packing.cores[0]).toEqual({ x: 8, y: 8, w: 100, h: 100 });
    for (const rect of packing.cores) expect([rect.w, rect.h]).toEqual([100, 100]);
  });

  it('TestR49_tiles_keep_at_least_twice_the_gap_between_them_and_stay_inside_the_atlas', () => {
    const packing = packTiles(ELDER_TOLERANCE, [], 8, 2048, DEFAULT_LAYOUT_POLICY)!;
    expect(packing).not.toBeNull();
    const grown = (r: PixelRect): PixelRect => ({ x: r.x - 8, y: r.y - 8, w: r.w + 16, h: r.h + 16 });
    for (const rect of packing.cores) {
      expect(rect.x).toBeGreaterThanOrEqual(8);
      expect(rect.y).toBeGreaterThanOrEqual(8);
      expect(rect.x + rect.w).toBeLessThanOrEqual(2048 - 8);
      expect(rect.y + rect.h).toBeLessThanOrEqual(2048 - 8);
    }
    for (let i = 0; i < 6; i += 1) for (let j = i + 1; j < 6; j += 1) expect(overlaps(grown(packing.cores[i]!), grown(packing.cores[j]!))).toBe(false);
  });

  it('TestR49_each_core_keeps_its_own_size_and_layer_position_in_the_result', () => {
    const packing = packTiles(ELDER_TOLERANCE, [], 8, 2048, DEFAULT_LAYOUT_POLICY)!;
    expect(packing.cores.map((rect) => [rect.w, rect.h])).toEqual(ELDER_TOLERANCE.map((tile) => [tile.w, tile.h]));
  });

  it('TestR49_the_elder_at_full_size_does_not_pack_without_rotation', () => {
    expect(packTiles(ELDER_FULL, [], 8, 2048, DEFAULT_LAYOUT_POLICY)).toBeNull();
  });

  it('TestR49_tiles_larger_than_the_atlas_allow_do_not_pack', () => {
    expect(packTiles(six(600, 600), [], 8, 1000, DEFAULT_LAYOUT_POLICY)).toBeNull();
  });

  it('TestR49_aux_tiles_are_placed_after_the_cores_without_overlap', () => {
    const aux: TileSize[] = Array.from({ length: 4 }, () => ({ w: 120, h: 140 }));
    const packing = packTiles(ELDER_TOLERANCE, aux, 8, 2048, DEFAULT_LAYOUT_POLICY)!;
    expect(packing).not.toBeNull();
    expect(packing.aux).toHaveLength(4);
    const all = [...packing.cores, ...packing.aux].map((r) => ({ x: r.x - 8, y: r.y - 8, w: r.w + 16, h: r.h + 16 }));
    for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) expect(overlaps(all[i]!, all[j]!)).toBe(false);
  });

  it('TestR49_aux_rectangles_come_back_in_the_order_the_aux_tiles_were_given', () => {
    const aux: TileSize[] = [{ w: 100, h: 90 }, { w: 130, h: 160 }, { w: 110, h: 120 }];
    const packing = packTiles(six(100, 100), aux, 8, 1000, DEFAULT_LAYOUT_POLICY)!;
    expect(packing.aux.map((rect) => [rect.w, rect.h])).toEqual([[100, 90], [130, 160], [110, 120]]);
  });

  it('TestR49_nothing_is_returned_when_the_cores_fit_but_the_aux_tiles_do_not', () => {
    const aux: TileSize[] = Array.from({ length: 30 }, () => ({ w: 300, h: 300 }));
    expect(packTiles(ELDER_TOLERANCE, aux, 8, 2048, DEFAULT_LAYOUT_POLICY)).toBeNull();
  });

  it('TestR49_a_later_core_order_wins_when_the_first_orders_fit_under_no_rule', () => {
    // Found by search: in a 100 x 100 atlas without gap, order 0 fails under all four rules and order 1 fits under best-short-side.
    const tiles: TileSize[] = [{ w: 37, h: 32 }, { w: 77, h: 67 }, { w: 21, h: 39 }, { w: 51, h: 23 }];
    const packing = packTiles(tiles, [], 0, 100, DEFAULT_LAYOUT_POLICY)!;
    expect([packing.orderIndex, packing.ruleName]).toEqual([1, 'best-short-side']);
  });

  it('TestR49_the_search_is_order_major_so_a_later_rule_wins_before_a_later_order', () => {
    // Orders 0 and 1 fail under every rule; order 2 fits under best-long-side (the second rule).
    const tiles: TileSize[] = [{ w: 39, h: 27 }, { w: 66, h: 29 }, { w: 23, h: 56 }, { w: 27, h: 54 }];
    const packing = packTiles(tiles, [], 0, 100, DEFAULT_LAYOUT_POLICY)!;
    expect([packing.orderIndex, packing.ruleName]).toEqual([2, 'best-long-side']);
  });

  it('TestR49_aux_tiles_are_placed_tallest_first_and_equal_heights_in_the_order_given', () => {
    const aux: TileSize[] = [{ w: 100, h: 50 }, { w: 100, h: 200 }, { w: 100, h: 200 }, { w: 60, h: 90 }];
    const packing = packTiles(ELDER_TOLERANCE, aux, 8, 2048, DEFAULT_LAYOUT_POLICY)!;
    const [short, firstTall, secondTall] = packing.aux;
    expect(firstTall!.y).toBeLessThan(secondTall!.y); // equal heights: the earlier one in the list gets the earlier slot
    expect(short!.y).toBeGreaterThan(secondTall!.y); // the shortest of the column is placed last
  });

  it('TestR49_the_same_input_gives_the_same_packing', () => {
    expect(packTiles(ELDER_TOLERANCE, [{ w: 150, h: 150 }], 8, 2048, DEFAULT_LAYOUT_POLICY)).toEqual(
      packTiles(ELDER_TOLERANCE, [{ w: 150, h: 150 }], 8, 2048, DEFAULT_LAYOUT_POLICY),
    );
  });
});

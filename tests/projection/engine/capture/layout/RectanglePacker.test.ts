import { describe, expect, it } from 'vitest';
import { RectanglePacker } from '../../../../../src/projection/engine/capture/layout/RectanglePacker';
import type { PixelRect, PlacementRule } from '../../../../../src/projection/engine/capture/layout/layoutTypes';
import { PLACEMENT_RULES } from '../../../../../src/projection/engine/capture/layout/placementRules';

const bestShort = PLACEMENT_RULES[0]!;
const overlaps = (a: PixelRect, b: PixelRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

describe('RectanglePacker', () => {
  it('TestR49_the_first_item_goes_to_the_top_left_corner', () => {
    for (const rule of PLACEMENT_RULES) expect(new RectanglePacker(500, 400).place({ w: 100, h: 50 }, rule)).toEqual({ x: 0, y: 0, w: 100, h: 50 });
  });

  it('TestR49_an_item_larger_than_the_bin_is_refused', () => {
    expect(new RectanglePacker(100, 100).place({ w: 101, h: 10 }, bestShort)).toBeNull();
    expect(new RectanglePacker(100, 100).place({ w: 10, h: 101 }, bestShort)).toBeNull();
  });

  it('TestR49_items_are_never_turned_to_fit', () => {
    const packer = new RectanglePacker(100, 200);
    expect(packer.place({ w: 200, h: 100 }, bestShort)).toBeNull();
  });

  it('TestR49_four_quarters_fill_the_bin_exactly', () => {
    const packer = new RectanglePacker(100, 100);
    const placed = [0, 1, 2, 3].map(() => packer.place({ w: 50, h: 50 }, bestShort));
    expect(placed.every((rect) => rect !== null)).toBe(true);
    expect(packer.place({ w: 1, h: 1 }, bestShort)).toBeNull();
  });

  it('TestR49_placed_items_never_overlap_and_stay_inside_the_bin', () => {
    const packer = new RectanglePacker(300, 300);
    const placed: PixelRect[] = [];
    for (const item of [{ w: 120, h: 200 }, { w: 90, h: 90 }, { w: 150, h: 60 }, { w: 60, h: 120 }, { w: 100, h: 100 }]) {
      const rect = packer.place(item, bestShort);
      if (rect) placed.push(rect);
    }
    expect(placed.length).toBeGreaterThan(3);
    for (const rect of placed) {
      expect(rect.x).toBeGreaterThanOrEqual(0);
      expect(rect.y).toBeGreaterThanOrEqual(0);
      expect(rect.x + rect.w).toBeLessThanOrEqual(300);
      expect(rect.y + rect.h).toBeLessThanOrEqual(300);
    }
    for (let i = 0; i < placed.length; i += 1) for (let j = i + 1; j < placed.length; j += 1) expect(overlaps(placed[i]!, placed[j]!)).toBe(false);
  });

  it('TestR49_equal_scores_go_to_the_smaller_y_then_the_smaller_x', () => {
    const flat: PlacementRule = { name: 'flat', score: () => 0 };
    const packer = new RectanglePacker(300, 300);
    packer.place({ w: 100, h: 100 }, flat); // leaves a right slot (x 100, y 0) and a bottom slot (x 0, y 100)
    expect(packer.place({ w: 50, h: 50 }, flat)).toEqual({ x: 100, y: 0, w: 50, h: 50 });
  });

  it('TestR49_best_short_side_ties_go_to_the_smaller_y_then_x_with_no_other_tie_break', () => {
    // After the 100 x 200 tile the 150 x 50 tile leaves a short side of 50 in the right slot (100, 0) and in the bottom slot (0, 200).
    const packer = new RectanglePacker(300, 300);
    packer.place({ w: 100, h: 200 }, bestShort);
    expect(packer.place({ w: 150, h: 50 }, bestShort)).toEqual({ x: 100, y: 0, w: 150, h: 50 });
  });

  it('TestR49_best_long_side_ties_go_to_the_smaller_y_then_x_with_no_other_tie_break', () => {
    // A 100 x 100 tile leaves 100 and 200 spare in the right slot (100, 0) and 200 and 0 spare in the bottom slot (0, 200): both long sides are 200.
    const bestLong = PLACEMENT_RULES[1]!;
    const packer = new RectanglePacker(300, 300);
    packer.place({ w: 100, h: 200 }, bestShort);
    expect(packer.place({ w: 100, h: 100 }, bestLong)).toEqual({ x: 100, y: 0, w: 100, h: 100 });
  });

  it('TestR49_the_same_calls_give_the_same_placements', () => {
    const run = () => {
      const packer = new RectanglePacker(400, 400);
      return [{ w: 150, h: 250 }, { w: 90, h: 90 }, { w: 200, h: 120 }].map((item) => packer.place(item, bestShort));
    };
    expect(run()).toEqual(run());
  });
});

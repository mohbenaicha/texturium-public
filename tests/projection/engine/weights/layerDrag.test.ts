import { describe, expect, it } from 'vitest';
import { addToActiveLayers, equalizeActiveLayers, restoreActiveLayers } from '../../../../src/projection/engine/weights/layerDrag';
import { createEmptyOverlapTable, type OverlapTable } from '../../../../src/projection/engine/weights/overlapTable';
import type { LayerValues } from '../../../../src/projection/engine/weights/layerValues';
import { computeExclusiveness } from '../../../../src/projection/engine/weights/layerExclusivity';

const ALL = [true, true, true, true, true, true];
const ONLY_FIRST = [true, false, false, false, false, false];
const neutral = (): LayerValues => ({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });

// Symmetric overlap of layers a and b: `area` texels, mean G of a over it, mean G of b over it.
function overlap(table: OverlapTable, a: number, b: number, area: number, meanA: number, meanB: number): void {
  table.area[a]![b] = area;
  table.area[b]![a] = area;
  table.meanG[a]![b] = meanA;
  table.meanG[b]![a] = meanB;
}

describe('addToActiveLayers', () => {
  it('R41 changes only the active layers and leaves the input alone', () => {
    const before = neutral();
    const after = addToActiveLayers(before, [true, false, true, false, false, false], 0.2);
    expect(after.v).toEqual([0.7, 0.5, 0.7, 0.5, 0.5, 0.5]);
    expect(before.v).toEqual(neutral().v);
  });

  it('R41 above 0.9 a drag amount moves the value a quarter as far, and the top of the range is still reached', () => {
    expect(addToActiveLayers({ v: [0.9, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.04).v[0]).toBeCloseTo(0.91, 12);
    expect(addToActiveLayers({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.8).v[0]).toBe(1); // 0.4 to 0.9, then 0.4 more is 0.1 of value
    expect(addToActiveLayers({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.5).v[0]).toBeCloseTo(0.925, 12);
    expect(addToActiveLayers({ v: [0.95, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, -0.2).v[0]).toBeCloseTo(0.9, 12); // 0.05 of value is 0.2 of drag in the slow zone
  });

  it('R41 an active layer at the top of the range holds every other layer at 0.9, the start of the exclusive range', () => {
    const after = addToActiveLayers({ v: [0.5, 1, 0.95, 0.6, 0.9, 0.2] }, ONLY_FIRST, 0.8);
    expect(after.v[0]).toBe(1);
    expect(after.v.slice(1)).toEqual([0.9, 0.9, 0.6, 0.9, 0.2]); // only layers above the hold move; the taper values below stay
  });

  it('R41 the hold is continuous: at exclusiveness d the others are held where their own exclusiveness is 1 - d', () => {
    for (const d of [0.1, 0.35, 0.5, 0.8]) {
      const v = 0.9 + 0.1 * (0.5 - Math.sin(Math.asin(1 - 2 * d) / 3)); // the value whose exclusiveness is d
      const after = addToActiveLayers({ v: [v, 1, 1, 1, 1, 1] }, ONLY_FIRST, 0);
      expect(computeExclusiveness(after.v[1]!, 0)).toBeCloseTo(1 - d, 6);
    }
  });

  it('R41 nothing is held while the active layers are below the exclusive range', () => {
    expect(addToActiveLayers({ v: [0.85, 1, 1, 1, 1, 1] }, ONLY_FIRST, 0.04).v.slice(1)).toEqual([1, 1, 1, 1, 1]);
  });

  it('R41 the hold does not touch layers below it, and removing from the active layer leaves the others where they are', () => {
    const lowered = addToActiveLayers({ v: [1, 0.9, 0.9, 0.5, 0.5, 0.5] }, ONLY_FIRST, -0.7);
    expect(lowered.v[0]).toBeCloseTo(0.6, 12); // 0.4 of drag to 0.9 (slow zone), 0.3 more
    expect(lowered.v.slice(1)).toEqual([0.9, 0.9, 0.5, 0.5, 0.5]);
  });

  it('R41 a negative amount removes and the result stays inside [0, 1]', () => {
    expect(addToActiveLayers(neutral(), ALL, -0.8).v).toEqual([0, 0, 0, 0, 0, 0]);
    expect(addToActiveLayers(neutral(), ALL, 0.8).v).toEqual([1, 1, 1, 1, 1, 1]);
  });

  it('R41 with no active layer nothing changes', () => {
    expect(addToActiveLayers({ v: [0.1, 0.2, 0.3, 0.4, 0.6, 0.9] }, [false, false, false, false, false, false], 0.3).v).toEqual([0.1, 0.2, 0.3, 0.4, 0.6, 0.9]);
  });
});

describe('equalizeActiveLayers', () => {
  it('R52 never moves a layer into the exclusive range, however large its target is', () => {
    // Layer 0 sees the shared texels at a graze (mean G 0.1) and layer 1 head on (1): the target value is far above 1.
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 1000, 0.1, 1);
    const after = equalizeActiveLayers(neutral(), ONLY_FIRST, 1, table);
    expect(after.v[0]).toBeCloseTo(0.9, 6);
  });

  it('R43 moves each active layer to the value that makes its effective weight equal the other layer (formula, amount 1)', () => {
    // Layer 0 sees the shared texels head on (mean G 1), layer 1 at a slant (0.5); both at multiplier 1.
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 1000, 1, 0.5);
    const after = equalizeActiveLayers(neutral(), ALL, 1, table);
    expect(after.v[0]).toBeCloseTo(0.25, 12); // needs multiplier 0.5 * 1 / 1 = 0.5 -> v = 0.25
    expect(after.v[1]).toBe(0.9); // needs multiplier 1 * 1 / 0.5 = 2 -> v = 1, held at 0.9 where the exclusive range starts (R52)
    expect(after.v.slice(2)).toEqual([0.5, 0.5, 0.5, 0.5]); // nothing overlaps these
  });

  it('R43 the amount moves the value only part of the way', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 1000, 1, 0.5);
    const after = equalizeActiveLayers(neutral(), ALL, 0.5, table);
    expect(after.v[0]).toBeCloseTo(0.375, 12);
    expect(after.v[1]).toBeCloseTo(0.75, 12);
  });

  it('R43 the target is the overlap-area-weighted mean over the overlapping layers', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 100, 1, 0.5); // layer 1 asks for multiplier 0.5 on 100 texels
    overlap(table, 0, 2, 300, 1, 1); // layer 2 asks for multiplier 1 on 300 texels
    const after = equalizeActiveLayers(neutral(), ONLY_FIRST, 1, table);
    expect(after.v[0]).toBeCloseTo((100 * 0.5 + 300 * 1) / 400 / 2, 12);
  });

  it('R43 other layers count with their current multiplier 2v, active or not', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 500, 1, 0.5);
    const values = { v: [0.5, 0.25, 0.5, 0.5, 0.5, 0.5] }; // layer 1 multiplier 0.5
    const after = equalizeActiveLayers(values, ONLY_FIRST, 1, table);
    expect(after.v[0]).toBeCloseTo((0.5 * 0.5) / 1 / 2, 12);
    expect(after.v[1]).toBe(0.25); // inactive: untouched (R41)
  });

  it('R43 all active layers are computed from the values before the call, not one after another', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 1000, 1, 0.5);
    const swapped = equalizeActiveLayers(neutral(), [false, true, true, false, false, false], 1, table);
    expect(swapped.v[1]).toBe(0.9); // uses layer 0's untouched multiplier 1; the target 1 is held at 0.9 (R52)
    const both = equalizeActiveLayers(neutral(), ALL, 1, table);
    expect(both.v[1]).toBe(swapped.v[1]);
  });

  it('R43 with nothing to equalize with, nothing changes', () => {
    const values = { v: [0.2, 0.4, 0.6, 0.8, 0.5, 0.5] };
    expect(equalizeActiveLayers(values, ALL, 1, createEmptyOverlapTable()).v).toEqual(values.v);
  });

  it('R43 an overlap whose active layer has no weight there is skipped instead of dividing by zero', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 100, 0, 0.5);
    const after = equalizeActiveLayers(neutral(), ONLY_FIRST, 1, table);
    expect(after.v.every(Number.isFinite)).toBe(true);
    expect(after.v[0]).toBe(0.5);
  });

  it('R43 the same state and amount always give the same result (a direct function, no drift)', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 1000, 1, 0.5);
    overlap(table, 1, 2, 400, 0.8, 0.3);
    const values = { v: [0.4, 0.6, 0.5, 0.5, 0.5, 0.5] };
    expect(equalizeActiveLayers(values, ALL, 0.3, table)).toEqual(equalizeActiveLayers(values, ALL, 0.3, table));
    expect(values.v).toEqual([0.4, 0.6, 0.5, 0.5, 0.5, 0.5]);
  });

  it('R43 an amount above 1 acts like 1 and the result stays inside [0, 1]', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 1000, 1, 0.5);
    expect(equalizeActiveLayers(neutral(), ALL, 7, table)).toEqual(equalizeActiveLayers(neutral(), ALL, 1, table));
  });
});

describe('restoreActiveLayers', () => {
  it('R43 moves active layers part of the way back to 0.5, from either side', () => {
    const after = restoreActiveLayers({ v: [0.9, 0.1, 0.5, 0.2, 0.7, 1] }, [true, true, true, false, true, true], -0.5);
    expect(after.v[0]).toBeCloseTo(0.7, 12);
    expect(after.v[1]).toBeCloseTo(0.3, 12);
    expect(after.v[2]).toBe(0.5);
    expect(after.v[3]).toBe(0.2); // inactive
    expect(after.v[4]).toBeCloseTo(0.6, 12);
    expect(after.v[5]).toBeCloseTo(0.75, 12);
  });

  it('R43 an amount of 1 restores the default and the sign of the amount does not matter', () => {
    const values = { v: [0.9, 0.1, 0.3, 0.2, 0.7, 1] };
    expect(restoreActiveLayers(values, ALL, 1).v).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(restoreActiveLayers(values, ALL, -0.4)).toEqual(restoreActiveLayers(values, ALL, 0.4));
  });

  it('custom R22 equalize over a table where one layer sees nothing (zero area, zero mean G) leaves that layer and the others finite and unchanged without partners', () => {
    const table = createEmptyOverlapTable();
    overlap(table, 0, 1, 500, 0.8, 0.4);
    const values: LayerValues = { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] };
    const after = equalizeActiveLayers(values, [true, true, false, false, true, false], 1, table);
    expect(after.v.every(Number.isFinite)).toBe(true);
    expect(after.v[4]).toBe(0.5); // no overlap with any other layer: no target
    expect(after.v[5]).toBe(0.5); // not active
  });

  it('R27 restore is gradual and is not a reset: a small amount leaves the layer away from 0.5', () => {
    expect(restoreActiveLayers({ v: [1, 0.5, 0.5, 0.5, 0.5, 0.5] }, ONLY_FIRST, 0.1).v[0]).toBeCloseTo(0.95, 12);
  });
});

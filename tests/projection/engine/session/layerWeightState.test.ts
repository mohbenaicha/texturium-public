import { describe, expect, it } from 'vitest';
import { LayerWeightState } from '../../../../src/projection/engine/session/layerWeightState';
import { createEmptyOverlapTable } from '../../../../src/projection/engine/weights/overlapTable';
import { LAYER_COUNT } from '../../../../src/projection/engine/weights/layerValues';

const inactive = () => new Array<boolean>(LAYER_COUNT).fill(false);

describe('LayerWeightState with layers that have no image (custom R22)', () => {
  const neutral = () => ({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
  const without = (...layers: number[]) => Array.from({ length: LAYER_COUNT }, (_, layer) => !layers.includes(layer));

  it('custom R22 every layer is enabled unless told otherwise, and isEnabled says which are not', () => {
    expect(new LayerWeightState(neutral()).enabled).toEqual(new Array<boolean>(LAYER_COUNT).fill(true));
    const state = new LayerWeightState(neutral(), without(1, 4));
    expect(state.enabled).toEqual([true, false, true, true, false, true]);
    expect([0, 1, 4].map((layer) => state.isEnabled(layer))).toEqual([true, false, false]);
  });

  it('custom R22 a disabled layer can never become active', () => {
    const state = new LayerWeightState(neutral(), without(2));
    state.setActive(2, true);
    state.setActive(3, true);
    expect(state.active).toEqual([false, false, false, true, false, false]);
  });

  it('custom R22 a drag leaves a disabled layer\'s value alone', () => {
    const state = new LayerWeightState(neutral(), without(2));
    for (const layer of [0, 1, 3, 4, 5]) state.setActive(layer, true);
    state.applyDrag({ op: 'add-remove', amount: 0.2 }, createEmptyOverlapTable());
    expect(state.values.v[2]).toBe(0.5);
    expect(state.values.v[0]).toBeCloseTo(0.7, 6);
  });

  it('custom R22 with one layer that has an image, add-remove and equalize drags do nothing', () => {
    const state = new LayerWeightState(neutral(), without(1, 2, 3, 4, 5));
    state.setActive(0, true);
    state.applyDrag({ op: 'add-remove', amount: 0.4 }, createEmptyOverlapTable());
    state.applyDrag({ op: 'equalize', amount: 0.4 }, createEmptyOverlapTable());
    expect(state.values).toEqual(neutral());
  });
});

describe('LayerWeightState', () => {
  it('engine R21 starts neutral with no layer active, and clamps the values it is given (R23)', () => {
    const state = new LayerWeightState({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
    expect(state.values.v).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(state.active).toEqual(inactive());
    const clamped = new LayerWeightState({ v: [2, -1, Number.NaN, 0.25, 0.5, 1] });
    expect(clamped.values.v).toEqual([1, 0, 0.5, 0.25, 0.5, 1]);
  });

  it('engine R23 hasLayer is true only for whole numbers from 0 to the last layer', () => {
    const state = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    expect([0, 5].every((layer) => state.hasLayer(layer))).toBe(true);
    expect([-1, 6, 1.5, Number.NaN].some((layer) => state.hasLayer(layer))).toBe(false);
  });

  it('engine R25 setActive changes only that layer and leaves earlier arrays untouched', () => {
    const state = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    const before = state.active;
    state.setActive(2, true);
    expect(state.active).toEqual([false, false, true, false, false, false]);
    expect(before).toEqual(inactive());
  });

  it('engine R25 an add-remove drag moves the active layers and ignores a non-finite amount', () => {
    const state = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    state.setActive(0, true);
    state.applyDrag({ op: 'add-remove', amount: 0.2 }, createEmptyOverlapTable());
    expect(state.values.v[0]).toBeCloseTo(0.7, 6);
    expect(state.values.v.slice(1)).toEqual([0.5, 0.5, 0.5, 0.5, 0.5]);
    state.applyDrag({ op: 'add-remove', amount: Number.NaN }, createEmptyOverlapTable());
    expect(state.values.v[0]).toBeCloseTo(0.7, 6);
  });

  it('engine R25 an amount beyond 1 is treated as 1', () => {
    const state = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    state.setActive(1, true);
    const reference = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    reference.setActive(1, true);
    state.applyDrag({ op: 'add-remove', amount: 7 }, createEmptyOverlapTable());
    reference.applyDrag({ op: 'add-remove', amount: 1 }, createEmptyOverlapTable());
    expect(state.values).toEqual(reference.values);
  });

  it('engine R63 in a level set an upward drag leaves the values of the layers that are not active', () => {
    const full = () => ({ v: [0.5, 1, 0.5, 0.5, 0.5, 0.5] });
    const level = new LayerWeightState(full(), undefined, LAYER_COUNT, true);
    level.setActive(0, true);
    expect(level.applyDrag({ op: 'add-remove', amount: 1 }, createEmptyOverlapTable())).toBe(1);
    expect(level.values.v.slice(0, 2)).toEqual([1, 1]);
    const older = new LayerWeightState(full());
    older.setActive(0, true);
    older.applyDrag({ op: 'add-remove', amount: 1 }, createEmptyOverlapTable());
    expect(older.values.v[1]).toBe(0.9); // the older rule holds the other layer down
  });

  it('engine R63 the active layers of a level set move as an older set moves them', () => {
    const start = () => ({ v: [0.05, 0.5, 0.95, 0.5, 0.5, 0.5] });
    for (const amount of [0.3, -0.3]) {
      const level = new LayerWeightState(start(), undefined, LAYER_COUNT, true);
      const older = new LayerWeightState(start());
      for (const state of [level, older]) {
        for (let layer = 0; layer < LAYER_COUNT; layer += 1) state.setActive(layer, true);
        state.applyDrag({ op: 'add-remove', amount }, createEmptyOverlapTable());
      }
      older.values.v.forEach((value, layer) => expect(level.values.v[layer]).toBeCloseTo(value, 9));
    }
  });

  it('engine R66 applyDrag says how far it applied, or nothing when it did not', () => {
    const state = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    state.setActive(0, true);
    expect(state.applyDrag({ op: 'add-remove', amount: -7 }, createEmptyOverlapTable())).toBe(-1);
    const alone = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) }, [true, false, false, false, false, false]);
    expect(alone.applyDrag({ op: 'add-remove', amount: 0.2 }, createEmptyOverlapTable())).toBeUndefined();
  });

  it('engine R43 a positive equalize drag moves the active layers to the overlap-based target and leaves inactive layers alone', () => {
    const table = createEmptyOverlapTable();
    table.area[0]![1] = table.area[1]![0] = 1000;
    table.meanG[0]![1] = 1; // layer 0 sees the shared texels head on, layer 1 at a slant
    table.meanG[1]![0] = 0.5;
    const both = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    both.setActive(0, true);
    both.setActive(1, true);
    both.applyDrag({ op: 'equalize', amount: 1 }, table);
    expect(both.values.v[0]).toBeCloseTo(0.25, 12);
    expect(both.values.v[1]).toBe(0.9); // equalize stops below the exclusive range (R52)
    const onlyFirst = new LayerWeightState({ v: new Array<number>(LAYER_COUNT).fill(0.5) });
    onlyFirst.setActive(0, true);
    onlyFirst.applyDrag({ op: 'equalize', amount: 1 }, table);
    expect(onlyFirst.values.v[1]).toBe(0.5);
  });

  it('engine R43 a negative drag moves only the active layers part of the way back to 0.5', () => {
    const state = new LayerWeightState({ v: [0.9, 0.1, 0.8, 0.5, 0.5, 0.5] });
    state.setActive(0, true);
    state.setActive(1, true);
    state.applyDrag({ op: 'equalize', amount: -0.5 }, createEmptyOverlapTable());
    expect(state.values.v[0]).toBeCloseTo(0.7, 12);
    expect(state.values.v[1]).toBeCloseTo(0.3, 12);
    expect(state.values.v[2]).toBe(0.8);
  });

  it('engine R27 resetLayer sets one value back to 0.5 and resetAll sets every value back', () => {
    const state = new LayerWeightState({ v: [0.1, 0.9, 0.2, 0.3, 0.4, 0.6] });
    state.resetLayer(1);
    expect(state.values.v).toEqual([0.1, 0.5, 0.2, 0.3, 0.4, 0.6]);
    state.resetAll();
    expect(state.values.v).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  });

  it('engine R28 round keeps four decimals and restore replaces the values', () => {
    const state = new LayerWeightState({ v: [0.123456, 0.5, 0.5, 0.5, 0.5, 0.5] });
    state.round();
    expect(state.values.v[0]).toBe(0.1235);
    state.restore({ v: [0.9, 0.8, 0.7, 0.6, 0.5, 0.4] });
    expect(state.values.v).toEqual([0.9, 0.8, 0.7, 0.6, 0.5, 0.4]);
  });
});

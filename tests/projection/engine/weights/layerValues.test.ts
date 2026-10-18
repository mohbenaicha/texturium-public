import { describe, expect, it } from 'vitest';
import * as layerValuesModule from '../../../../src/projection/engine/weights/layerValues';
import {
  LAYER_COUNT,
  clampLayerValues,
  computeInteriorMultiplier,
  createDefaultLayerValues,
  createHunyuanPreset,
  resetAllLayerValues,
  resetLayerValue,
  roundLayerValues,
} from '../../../../src/projection/engine/weights/layerValues';
import { edgeProfile } from '../../../../src/projection/engine/weights/edgeProfile';

describe('layer values', () => {
  it('R21 every layer starts at the neutral value 0.5', () => {
    expect(createDefaultLayerValues().v).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(LAYER_COUNT).toBe(6);
  });

  it('R23 values are clamped to [0, 1] and anything not finite becomes neutral', () => {
    const clamped = clampLayerValues({ v: [-0.5, 1.5, 0.3, Number.NaN, Infinity, -Infinity] });
    expect(clamped.v).toEqual([0, 1, 0.3, 0.5, 0.5, 0.5]);
  });

  it('R23 the multiplier is 0 at v = 0, 1 at 0.5 and at most 2 at 1 (deep inside the layer)', () => {
    const rmax = 10;
    expect(edgeProfile(0, rmax, rmax)).toBe(0);
    expect(edgeProfile(0.5, rmax, rmax)).toBe(1);
    expect(edgeProfile(1, rmax, rmax)).toBeLessThanOrEqual(2);
    expect(computeInteriorMultiplier(0)).toBe(0);
    expect(computeInteriorMultiplier(0.5)).toBe(1);
    expect(computeInteriorMultiplier(1)).toBe(2);
  });

  it('R23 the interior multiplier is 2v, which is what the edge profile gives at or beyond its reach cap', () => {
    for (const v of [0, 0.1, 0.25, 0.4, 0.5, 0.6, 0.75, 0.9, 1]) {
      expect(computeInteriorMultiplier(v)).toBeCloseTo(edgeProfile(v, 50, 10), 12);
    }
  });

  it('R23 there is no pair slider or pair API in the layer value modules', () => {
    expect(Object.keys(layerValuesModule).filter((name) => /pair/i.test(name))).toEqual([]);
  });

  it('R22 the Hunyuan preset stores the multipliers [1, 0.1, 0.5, 0.1, 0.05, 0.05] as v = multiplier / 2', () => {
    const preset = createHunyuanPreset();
    expect(preset.v).toEqual([0.5, 0.05, 0.25, 0.05, 0.025, 0.025]);
    preset.v.forEach((v, i) => expect(computeInteriorMultiplier(v)).toBeCloseTo([1, 0.1, 0.5, 0.1, 0.05, 0.05][i]!, 12));
  });

  it('R28 values are rounded to 1e-4 and rounding twice changes nothing', () => {
    const rounded = roundLayerValues({ v: [0.123456, 0.00004, 0.99996, 0.5, 0.33336, 1] });
    expect(rounded.v).toEqual([0.1235, 0, 1, 0.5, 0.3334, 1]);
    expect(roundLayerValues(rounded)).toEqual(rounded);
  });

  it('R27 resetting one layer sets only that layer to 0.5 and does not change the input', () => {
    const before = { v: [0.1, 0.2, 0.3, 0.4, 0.8, 0.9] };
    const after = resetLayerValue(before, 2);
    expect(after.v).toEqual([0.1, 0.2, 0.5, 0.4, 0.8, 0.9]);
    expect(before.v).toEqual([0.1, 0.2, 0.3, 0.4, 0.8, 0.9]);
  });

  it('R27 resetting everything gives the default values', () => {
    expect(resetAllLayerValues()).toEqual(createDefaultLayerValues());
  });
});

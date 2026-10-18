export const LAYER_COUNT = 6;
const NEUTRAL = 0.5;
const ROUNDING_STEP = 1e4; // values are stored to 1e-4 (R28)
// Hunyuan's per-view multipliers in layer order Front, Right, Back, Left, Top, Bottom (R22).
const HUNYUAN_MULTIPLIERS = [1, 0.1, 0.5, 0.1, 0.05, 0.05];

// One value per core layer, each in [0, 1], neutral 0.5 (R23). Operations return new records.
export interface LayerValues {
  v: number[];
}

export function createDefaultLayerValues(): LayerValues {
  return { v: new Array<number>(LAYER_COUNT).fill(NEUTRAL) };
}

// R23: every value inside [0, 1]; anything that is not a finite number becomes neutral.
export function clampLayerValues(values: LayerValues): LayerValues {
  return { v: values.v.map((value) => (Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : NEUTRAL)) };
}

// R28: the stored precision. Applied when a drag ends, not during it.
export function roundLayerValues(values: LayerValues): LayerValues {
  return { v: values.v.map((value) => Math.round(value * ROUNDING_STEP) / ROUNDING_STEP) };
}

// R22: the preset stores each multiplier as v = multiplier / 2.
export function createHunyuanPreset(): LayerValues {
  return { v: HUNYUAN_MULTIPLIERS.map((multiplier) => multiplier / 2) };
}

// The multiplier a layer has away from its edge (reach at or beyond the cap): exactly 2v, the same convention as R22.
export function computeInteriorMultiplier(v: number): number {
  return 2 * v;
}

// R27 level 1 for the value part: one layer back to neutral.
export function resetLayerValue(values: LayerValues, layer: number): LayerValues {
  return { v: values.v.map((value, i) => (i === layer ? NEUTRAL : value)) };
}

// R27 level 2 for the value part: all layers back to neutral.
export function resetAllLayerValues(): LayerValues {
  return createDefaultLayerValues();
}

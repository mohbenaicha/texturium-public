import { EXCLUSIVE_VALUE_START, computeExclusiveness, computeValueForExclusiveness } from './layerExclusivity';
import { LAYER_COUNT, computeInteriorMultiplier, type LayerValues } from './layerValues';
import type { OverlapTable } from './overlapTable';

const NEUTRAL = 0.5;
const MIN_G = 1e-9; // below this a layer has no usable weight on the shared texels

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

// R41: above the exclusive start the R52 ramp takes an even share from 64% to 100% within a tenth of the value range, so a drag amount
// moves the value only a quarter as far there. The drag coordinate is the value itself below the start and stretched above it.
const SLOW_ZONE_STRETCH = 4;
export const toDragCoordinate = (value: number): number =>
  value <= EXCLUSIVE_VALUE_START ? value : EXCLUSIVE_VALUE_START + (value - EXCLUSIVE_VALUE_START) * SLOW_ZONE_STRETCH;
export const fromDragCoordinate = (coordinate: number): number =>
  coordinate <= EXCLUSIVE_VALUE_START ? coordinate : EXCLUSIVE_VALUE_START + (coordinate - EXCLUSIVE_VALUE_START) / SLOW_ZONE_STRETCH;

// R41: add (positive) or remove (negative) the amount on every active layer. Inactive layers keep their values, except that they
// are held at or below the value whose exclusiveness is 1 - d, d being the largest exclusiveness of an active layer (R52): the
// raised layer can then reach 100% and the others lose only the share they would take from it.
export function addToActiveLayers(values: LayerValues, active: boolean[], amount: number): LayerValues {
  const raised = values.v.map((value, i) => (active[i] ? clamp01(fromDragCoordinate(toDragCoordinate(value) + amount)) : value));
  const d = Math.max(0, ...raised.map((value, i) => (active[i] ? computeExclusiveness(value, 0) : 0)));
  if (d === 0) return { v: raised };
  const hold = computeValueForExclusiveness(1 - d);
  return { v: raised.map((value, i) => (active[i] ? value : Math.min(value, hold))) };
}

// R43: the value of layer i that would make its effective weight equal the other layers' over the texels they share: the
// overlap-area-weighted mean over j of Gbar[j][i] * m_j / Gbar[i][j], as a value (multiplier / 2). Undefined with no usable overlap.
function computeEqualizedTarget(values: LayerValues, overlap: OverlapTable, layer: number): number | undefined {
  let weighted = 0;
  let area = 0;
  for (let j = 0; j < LAYER_COUNT; j += 1) {
    if (j === layer) continue;
    const shared = overlap.area[layer]![j]!;
    const own = overlap.meanG[layer]![j]!;
    if (shared <= 0 || own < MIN_G) continue;
    weighted += shared * ((overlap.meanG[j]![layer]! * computeInteriorMultiplier(values.v[j]!)) / own);
    area += shared;
  }
  if (area === 0) return undefined;
  return clamp01(weighted / area / 2);
}

// R43: each active layer moves `amount` (0-1) of the way to its equalized target. Every target is computed from the values
// before the call, so the result does not depend on layer order and the same inputs always give the same output.
export function equalizeActiveLayers(values: LayerValues, active: boolean[], amount: number, overlap: OverlapTable): LayerValues {
  const step = clamp01(amount);
  return {
    v: values.v.map((value, i) => {
      if (!active[i]) return value;
      const target = computeEqualizedTarget(values, overlap, i);
      // R52: equalize never writes into the exclusive range.
      return target === undefined ? value : Math.min(EXCLUSIVE_VALUE_START, clamp01(value + (target - value) * step));
    }),
  };
}

// R43: each active layer moves |amount| (0-1) of the way back to neutral. Not a reset (R27).
export function restoreActiveLayers(values: LayerValues, active: boolean[], amount: number): LayerValues {
  const step = clamp01(Math.abs(amount));
  return { v: values.v.map((value, i) => (active[i] ? value * (1 - step) + NEUTRAL * step : value)) };
}

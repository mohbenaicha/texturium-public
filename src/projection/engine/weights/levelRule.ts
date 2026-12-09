// Engine R60-R65: how the layer value and the brush make one level, for level sets. A level is where a layer stands at a spot (0-1);
// the brush map stores g = 1 + 2 (level - v), so g = 1 is unbrushed. The GLSL twin is reproject/shaders/levelRule.glsl and must
// stay identical.
import { computeEqualizeTarget, computeGainWeight } from './gainWeight';
import { fromDragCoordinate, toDragCoordinate } from './layerDrag';
import { computeExclusiveness, computeValueForExclusiveness, EXCLUSIVE_VALUE_START } from './layerExclusivity';

const MIN_DIVISOR = 1e-4;
const TOP_COORDINATE = toDragCoordinate(1);

const clamp = (x: number, low: number, high: number): number => Math.min(high, Math.max(low, x));

// A whole run of Add/Remove steps in drag coordinates: min(ceiling, max(floor, coordinate + shift)).
export interface DragSteps {
  shift: number;
  floor: number;
  ceiling: number;
}

export const NO_DRAG_STEPS: DragSteps = { shift: 0, floor: 0, ceiling: TOP_COORDINATE };

export const computeLevel = (layerValue: number, stored: number): number => layerValue + (stored - 1) / 2;
export const computeStoredBrush = (level: number, layerValue: number): number => 1 + 2 * (level - layerValue);
export const computeStoredRange = (layerValue: number): { min: number; max: number } => ({
  min: computeStoredBrush(0, layerValue),
  max: computeStoredBrush(1, layerValue),
});

// R60: the factor on a layer's geometric weight. `edge` is the edge profile of the layer value at this spot. Above the layer value
// the brush adds weight, below it scales the layer's own down to nothing at level 0.
export function computeLevelWeight(stored: number, layerValue: number, edge: number): number {
  if (stored >= 1) return Math.max(0, edge + computeGainWeight(stored) - 1);
  return edge * computeGainWeight(Math.max(0, 1 + (stored - 1) / Math.max(MIN_DIVISOR, 2 * layerValue)));
}

// R61.
export const computeLevelExclusiveness = (level: number): number => computeExclusiveness(level, 0);

// R65: the highest level another layer may keep where a layer has this exclusiveness.
export const computeHoldLevel = (exclusiveness: number): number => computeValueForExclusiveness(1 - exclusiveness);

export function addDragStep(steps: DragSteps, amount: number): DragSteps {
  return {
    shift: steps.shift + amount,
    floor: clamp(steps.floor + amount, 0, TOP_COORDINATE),
    ceiling: clamp(steps.ceiling + amount, 0, TOP_COORDINATE),
  };
}

// R63: where a layer value or a spot's level ends up after the steps.
export function moveLevel(level: number, steps: DragSteps): number {
  return clamp(fromDragCoordinate(clamp(toDragCoordinate(level) + steps.shift, steps.floor, steps.ceiling)), 0, 1);
}

// R64: a spot follows its layer value from `fromValue` to `toValue` and is never raised past the exclusive start.
export function offsetLevel(level: number, fromValue: number, toValue: number): number {
  return Math.min(clamp(level + toValue - fromValue, 0, 1), Math.max(level, EXCLUSIVE_VALUE_START));
}

// R62: the stored value that gives the layer the weight factor `asked`, never above the exclusive start.
export function computeEqualizeStored(asked: number, layerValue: number, edge: number): number {
  const stored =
    asked >= edge
      ? computeEqualizeTarget(asked - edge + 1)
      : 1 + (computeEqualizeTarget(asked / edge) - 1) * 2 * layerValue;
  return clamp(stored, computeStoredRange(layerValue).min, computeStoredBrush(EXCLUSIVE_VALUE_START, layerValue));
}

import { LAYER_COUNT } from '../modeStore';
import { rankClosestLayers, type Direction } from './pickClosestLayer';

interface NearestInput {
  orbitViewDirection: Direction | null; // null until the viewport has reported one
  viewDirections: readonly Direction[];
  enabledLayers?: readonly boolean[]; // custom R22: a layer whose camera has no image is never counted; all true when omitted
}

// R18: how many cameras the proximity outline marks.
const NEAREST_COUNT = 3;

/** R18: one flag per layer, true for the up to three enabled cameras that look most like the orbit camera. All false until there is a direction. */
export function nearestLayers({ orbitViewDirection, viewDirections, enabledLayers }: NearestInput): boolean[] {
  const nearest = orbitViewDirection === null ? [] : rankClosestLayers(orbitViewDirection, viewDirections).filter((layer) => enabledLayers?.[layer] !== false).slice(0, NEAREST_COUNT);
  return Array.from({ length: LAYER_COUNT }, (_, layer) => nearest.includes(layer));
}

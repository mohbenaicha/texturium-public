import { LAYER_COUNT } from '../modeStore';
import { rankClosestLayers, type Direction } from './pickClosestLayer';

interface AccentInput {
  activeLayers: readonly boolean[];
  orbiting: boolean;
  orbitViewDirection: Direction | null; // null until the viewport has reported one
  viewDirections: readonly Direction[];
  enabledLayers?: readonly boolean[]; // custom R22: a layer whose camera has no image is never lit; all true when omitted
}

interface Accents {
  channel: 'background' | 'border';
  lit: boolean[]; // one flag per layer
}

// R18: how many cameras the border channel lights.
const NEAREST_COUNT = 3;

/**
 * The two indicator channels of the layers (mode R18), never both at once. Not orbiting: the background channel lights every active layer.
 * Orbiting: the border channel lights the up to three cameras nearest to the orbit camera, and the active flags are not shown.
 */
export function computeAccents({ activeLayers, orbiting, orbitViewDirection, viewDirections, enabledLayers }: AccentInput): Accents {
  const isEnabled = (layer: number): boolean => enabledLayers?.[layer] !== false;
  if (!orbiting) return { channel: 'background', lit: Array.from({ length: LAYER_COUNT }, (_, layer) => activeLayers[layer] === true && isEnabled(layer)) };
  const nearest = orbitViewDirection === null ? [] : rankClosestLayers(orbitViewDirection, viewDirections).filter(isEnabled).slice(0, NEAREST_COUNT);
  return { channel: 'border', lit: Array.from({ length: LAYER_COUNT }, (_, layer) => nearest.includes(layer)) };
}

import { MAX_GAIN } from './brushMaps';

// R52: where a layer's value or brush gain enters the top of its range the layer turns exclusive: it takes the texel from the
// other layers. The GLSL twin is in reproject/shaders/liveBlend.frag.glsl and must stay identical.
export const EXCLUSIVE_VALUE_START = 0.9; // layer value, the range is [0, 1]
export const EXCLUSIVE_GAIN_START = 1.8; // brush gain, the range is [0, MAX_GAIN]
const MAX_VALUE = 1;

function smoothRamp(x: number, start: number, end: number): number {
  const t = Math.min(1, Math.max(0, (x - start) / (end - start)));
  return t * t * (3 - 2 * t);
}

// 0 below the exclusive range, 1 at the top of the value range or of the gain range, smooth between.
export function computeExclusiveness(layerValue: number, gain: number): number {
  return Math.max(smoothRamp(layerValue, EXCLUSIVE_VALUE_START, MAX_VALUE), smoothRamp(gain, EXCLUSIVE_GAIN_START, MAX_GAIN));
}

// R41: the layer value whose exclusiveness is `exclusiveness` (the inverse of the value ramp): 0.9 at 0, the top of the range at 1.
export function computeValueForExclusiveness(exclusiveness: number): number {
  const y = Math.min(1, Math.max(0, exclusiveness));
  const t = 0.5 - Math.sin(Math.asin(1 - 2 * y) / 3); // the smoothstep 3t^2 - 2t^3 = y solved for t
  return EXCLUSIVE_VALUE_START + (MAX_VALUE - EXCLUSIVE_VALUE_START) * t;
}

// The factor on a layer's weight: `own` is the layer's exclusiveness times its depth visibility, `strongest` the largest of those
// over the layers that see the texel. An exclusive layer keeps its weight and takes the others' away.
export function computeExclusiveFactor(own: number, strongest: number): number {
  return Math.min(1, Math.max(0, 1 - strongest + own));
}

import { EXCLUSIVE_GAIN_START } from './layerExclusivity';

// R13: the weight a brush gain gives a layer. Half the gain is the layer's share of an even two-layer overlap, so beta is the odds of
// that share. From gain 1.8 on it stays at 9 and the exclusive ramp of R52 takes the share on to 1. The GLSL twin is in
// reproject/shaders/gainWeight.glsl and must stay identical.
export function computeGainWeight(gain: number): number {
  const capped = Math.min(gain, EXCLUSIVE_GAIN_START);
  return capped / (2 - capped);
}

const MAX_WEIGHT = computeGainWeight(EXCLUSIVE_GAIN_START);

// R25: the gain that gives a layer `weightRatio` times its neutral weight, at most 1.8 so equalize never enters the exclusive range.
export function computeEqualizeTarget(weightRatio: number): number {
  const ratio = Math.min(MAX_WEIGHT, Math.max(0, weightRatio));
  return (2 * ratio) / (1 + ratio);
}

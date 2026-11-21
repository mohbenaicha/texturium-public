import { computeGainWeight } from './gainWeight';

// mask-mode R3: the layer whose colour a texel shows in a mask set. The GLSL twin is the HARD_BLEND branch of
// reproject/shaders/liveBlend.frag.glsl and must stay identical.
export const CLAIM_VALUE = 0.95; // a layer value at or above this claims every texel the layer sees
export const CLAIM_GAIN = 1.5; // a brush gain at or above this claims the texel
export const DEAD_GAIN = 0.5; // a brush gain at or below this takes the layer out of the texel
export const CLAIM_EDGE_WEIGHT = 0.001; // a claim needs this much G (cos, taper, depth visibility): a sliver at the silhouette cannot claim

export interface WinnerCandidate {
  sees: boolean; // the layer's image covers the texel, passes its depth test, and its pixel there is not `none`
  value: number; // the layer's value, 0 to 1
  gain: number; // the brush gain at the texel, 0 to 2
  edgeWeight: number; // G = cos^sharpness * edge taper * visibility
  edgeMultiplier: number; // m, from the layer value and the distance to the image edge
}

/** 0 out, 1 competes, 2 claims. */
function tierOf(candidate: WinnerCandidate): 0 | 1 | 2 {
  if (!candidate.sees || candidate.gain <= DEAD_GAIN) return 0;
  const claims = candidate.gain >= CLAIM_GAIN || candidate.value >= CLAIM_VALUE;
  return claims && candidate.edgeWeight > CLAIM_EDGE_WEIGHT ? 2 : 1;
}

/** The index of the winning layer, or null when no layer qualifies (the texel is uncovered). Tier first, then weight G * m * gainWeight(b), then the lower index. */
export function selectWinner(candidates: readonly WinnerCandidate[]): number | null {
  let winner: number | null = null;
  let bestTier = 0;
  let bestWeight = -1;
  candidates.forEach((candidate, index) => {
    const tier = tierOf(candidate);
    if (tier === 0) return;
    const weight = candidate.edgeWeight * candidate.edgeMultiplier * computeGainWeight(candidate.gain);
    if (tier > bestTier || (tier === bestTier && weight > bestWeight)) {
      winner = index;
      bestTier = tier;
      bestWeight = weight;
    }
  });
  return winner;
}

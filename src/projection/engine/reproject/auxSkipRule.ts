import { AUX_SKIP_COVERED_FRACTION } from './reprojectParams';

export interface AuxSkipDecision {
  usableTexels: number; // texels the aux view could contribute to
  coveredTexels: number; // of those, already covered by the core layers or an earlier aux view
  alreadyCoveredPct: number;
  skipped: boolean;
}

// R17: an aux view is skipped when more than 99% of its usable texels are already covered. No usable texels counts as covered.
export function decideAuxSkip(usable: Uint8Array, covered: Uint8Array): AuxSkipDecision {
  let usableTexels = 0;
  let coveredTexels = 0;
  for (let i = 0; i < usable.length; i += 1) {
    if (usable[i] === 0) continue;
    usableTexels += 1;
    if (covered[i] !== 0) coveredTexels += 1;
  }
  const ratio = usableTexels > 0 ? coveredTexels / usableTexels : 1;
  return { usableTexels, coveredTexels, alreadyCoveredPct: 100 * ratio, skipped: ratio > AUX_SKIP_COVERED_FRACTION };
}

// After an aux view is accumulated its usable texels count as covered for the views that follow.
export function markUsableAsCovered(usable: Uint8Array, covered: Uint8Array): void {
  for (let i = 0; i < usable.length; i += 1) if (usable[i] !== 0) covered[i] = 1;
}

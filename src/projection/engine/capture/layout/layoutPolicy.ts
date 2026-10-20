import { PLACEMENT_RULES } from './placementRules';
import type { LayoutPolicy, ScaleInput } from './layoutTypes';

// R49: the factor that takes a trimmed tile to the area of its weight square, kept inside the atlas. The second term keeps the
// scaled square within the atlas side; the third keeps the snapped tile (up to one pixel larger on each side) inside the atlas
// minus its two gaps.
export function scaleToAppointedArea(input: ScaleInput): number {
  const { atlasPx, gapPx, squarePx, trimWidthPx, trimHeightPx } = input;
  const toAppointedArea = Math.sqrt((squarePx * squarePx) / (trimWidthPx * trimHeightPx));
  const squareCap = atlasPx / squarePx;
  const tileCap = (atlasPx - 2 * gapPx - 2) / Math.max(trimWidthPx, trimHeightPx);
  return Math.max(1, Math.min(toAppointedArea, squareCap, tileCap));
}

// R49: k_i(s) = k_i * (1 - s * tau_i); the result may fall below 1 by at most the tolerance.
export function shrinkByTolerance(fullFactor: number, shrinkShare: number, tolerance: number): number {
  return fullFactor * (1 - shrinkShare * tolerance);
}

// R49: when the aux views do not fit, give up the least useful one, the last of the selection order.
export function dropLastSelected(keptAuxIndices: readonly number[]): readonly number[] {
  return keptAuxIndices.slice(0, -1);
}

// The one place the layout numbers live (R49, atlas-layout-architecture.md).
export const DEFAULT_LAYOUT_POLICY: LayoutPolicy = {
  coreWeights: [0.54, 0.32, 0.43, 0.32, 0.22, 0.22],
  coreTolerances: [0.1, 0.15, 0.1, 0.15, 0.1, 0.15],
  trimGrowthShare: 0.01,
  gapPx: (atlasPx) => Math.max(1, Math.round(atlasPx / 256)),
  auxSideRange: { minShare: 0.07, maxShare: 0.22 },
  shrinkSearchSteps: 8,
  auxSearchSteps: 10,
  scaleRule: scaleToAppointedArea,
  shrinkRule: shrinkByTolerance,
  placementRules: PLACEMENT_RULES,
  dropRule: dropLastSelected,
};

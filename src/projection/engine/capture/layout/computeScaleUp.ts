import type { FractionRect, LayoutPolicy, PixelRect } from './layoutTypes';

const EPSILON = 1e-9;

// R49: the side in pixels of a core view's weight square.
export function computeWeightSquarePx(weight: number, atlasPx: number): number {
  return Math.floor(weight * atlasPx + EPSILON);
}

// R4: the silhouette bounds (fractions of the weight square) snapped outward to whole pixels of that square's grid and grown by
// max(growth share of the side, the gap) pixels on every side, clamped to the square. Returned as fractions of the square.
export function snapTrimToGrid(silhouette: FractionRect, squarePx: number, gapPx: number, growthShare: number): FractionRect {
  const growth = Math.max(Math.ceil(growthShare * squarePx - EPSILON), gapPx);
  const start = (fraction: number) => Math.max(0, Math.floor(fraction * squarePx + EPSILON) - growth);
  const end = (fraction: number) => Math.min(squarePx, Math.ceil(fraction * squarePx - EPSILON) + growth);
  const x0 = start(silhouette.x);
  const y0 = start(silhouette.y);
  const x1 = end(silhouette.x + silhouette.w);
  const y1 = end(silhouette.y + silhouette.h);
  return { x: x0 / squarePx, y: y0 / squarePx, w: (x1 - x0) / squarePx, h: (y1 - y0) / squarePx };
}

// R49: k_i for the six core views (layer order), the factor that takes each trim to its appointed size.
export function computeFullScaleFactors(trims: readonly FractionRect[], atlasPx: number, policy: LayoutPolicy): number[] {
  const gapPx = policy.gapPx(atlasPx);
  return trims.map((trim, layer) => {
    const squarePx = computeWeightSquarePx(policy.coreWeights[layer]!, atlasPx);
    return policy.scaleRule({
      atlasPx,
      gapPx,
      squarePx,
      trimWidthPx: Math.round(trim.w * squarePx),
      trimHeightPx: Math.round(trim.h * squarePx),
    });
  });
}

// R49: N_i = round(n_i * k_i(s)) for the six core views, the square side each tile is rendered at.
export function computeSquareSides(fullFactors: readonly number[], shrinkShare: number, atlasPx: number, policy: LayoutPolicy): number[] {
  return fullFactors.map((factor, layer) => {
    const squarePx = computeWeightSquarePx(policy.coreWeights[layer]!, atlasPx);
    return Math.round(squarePx * policy.shrinkRule(factor, shrinkShare, policy.coreTolerances[layer]!));
  });
}

// R49: the trim on the N x N pixel grid of its square (start rounded down, end rounded up), the tile that is rendered and packed.
export function computeTileRect(trim: FractionRect, squareSidePx: number): PixelRect {
  const x0 = Math.max(0, Math.floor(trim.x * squareSidePx + EPSILON));
  const y0 = Math.max(0, Math.floor(trim.y * squareSidePx + EPSILON));
  const x1 = Math.min(squareSidePx, Math.ceil((trim.x + trim.w) * squareSidePx - EPSILON));
  const y1 = Math.min(squareSidePx, Math.ceil((trim.y + trim.h) * squareSidePx - EPSILON));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

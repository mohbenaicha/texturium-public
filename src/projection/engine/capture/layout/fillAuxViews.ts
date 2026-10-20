import { searchAuxSide } from './searchAuxSide';

// One fill view and the square side it was given (the position in the aux list given to the layout, not a camera index).
export interface FillView {
  index: number;
  sidePx: number;
}

// R50: the extra views, in pick order, each at the largest side in [minSide, maxSide] at which `fitsWith` still accepts everything
// placed so far plus this view. A view that fits at no side is unplaced and the next one is still tried; a placed view keeps its side.
export function fillAuxViews(
  extraIndices: readonly number[],
  minSide: number,
  maxSide: number,
  steps: number,
  fitsWith: (views: readonly FillView[]) => boolean,
): { placed: FillView[]; unplaced: number[] } {
  const placed: FillView[] = [];
  const unplaced: number[] = [];
  for (const index of extraIndices) {
    const side = searchAuxSide((sidePx) => fitsWith([...placed, { index, sidePx }]), minSide, maxSide, steps);
    if (side === null) unplaced.push(index);
    else placed.push({ index, sidePx: side });
  }
  return { placed, unplaced };
}

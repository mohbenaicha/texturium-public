// R49: the largest whole-pixel aux square side in [minSide, maxSide] at which all aux tiles pack, by a bounded binary search.
// Null when even the smallest side does not fit. The packer need not be monotone in the side, so the result is the largest
// feasible side the search visits, not a proven maximum.
export function searchAuxSide(fitsAt: (sidePx: number) => boolean, minSide: number, maxSide: number, steps: number): number | null {
  if (!fitsAt(minSide)) return null;
  let low = minSide;
  let high = maxSide;
  for (let step = 0; step < steps && low < high; step += 1) {
    const middle = Math.ceil((low + high) / 2);
    if (fitsAt(middle)) low = middle;
    else high = middle - 1;
  }
  return low;
}

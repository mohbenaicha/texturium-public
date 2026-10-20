// R49: the smallest shrink share in [0, 1] at which the six core tiles pack. Tries 0 (full size), then 1 (the whole tolerance),
// then bisects; the result is the smallest feasible share the search visits, which is deterministic but not provably the smallest.
export function searchShrinkShare(fits: (shrinkShare: number) => boolean, bisectionSteps: number): number | null {
  if (fits(0)) return 0;
  if (!fits(1)) return null;
  let low = 0;
  let high = 1;
  for (let step = 0; step < bisectionSteps; step += 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) high = middle;
    else low = middle;
  }
  return high;
}

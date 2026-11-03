export type SelectionChange = 'replace' | 'add' | 'remove' | 'toggle';

/** A new selection from the current one (which is left alone). Element ids are the global ids of elementIds.ts. */
export function changeSelection(current: ReadonlySet<number>, change: SelectionChange, elements: readonly number[]): Set<number> {
  const next = change === 'replace' ? new Set<number>() : new Set(current);
  for (const element of elements) {
    if (change === 'remove') next.delete(element);
    else if (change === 'toggle' && current.has(element)) next.delete(element);
    else next.add(element);
  }
  return next;
}

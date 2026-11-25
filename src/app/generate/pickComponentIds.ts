const nameKey = (name: string): string => name.trim().toLowerCase();

/**
 * Mask-generation R24: one component id per described component. A component named like a row of the record (trimmed, case ignored) takes that row's id, so the
 * Bake replaces the row in place (mask-mode R11 step 4); a row is taken once, rows that share a name are taken in label order, and every other component gets a
 * fresh id from `newId` (a UUID in the run).
 */
export function pickComponentIds(components: ReadonlyArray<{ name: string }>, existing: ReadonlyArray<{ name: string; id: string }>, newId: () => string): string[] {
  const free = existing.map((row) => ({ key: nameKey(row.name), id: row.id, taken: false }));
  return components.map((component) => {
    const key = nameKey(component.name);
    const row = free.find((candidate) => !candidate.taken && candidate.key === key);
    if (row === undefined) return newId();
    row.taken = true;
    return row.id;
  });
}

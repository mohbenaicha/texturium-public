export const MAX_MERGE_DISTANCE = 10;

/** R19: the distance typed in the Merge field, or null when it is not a number from 0 to 10 (0 merges exact duplicates). */
export function parseMergeDistance(text: string): number | null {
  const trimmed = text.trim().replace(',', '.');
  if (trimmed === '' || !/^\d*\.?\d+$|^\d+\.$/.test(trimmed)) return null;
  const value = Number(trimmed);
  return Number.isFinite(value) && value >= 0 && value <= MAX_MERGE_DISTANCE ? value : null;
}

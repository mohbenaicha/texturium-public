import { makeRow, type BaseMaterialTable, type Component, type MaskRow, type MaterialMatch } from '../../materialMasks';
import type { MaskPlan } from '../../projects/records/maskPlanRecord';

const UNMATCHED: MaterialMatch = { material: 'Generic', top3: [], kind: 'keyword' };

/**
 * Mask-mode R12: one row per component of the plan (name, description, location, the matched material's roughness and metal; no height), the colour mixin off.
 * Without matches every row starts at Generic.
 */
export function buildRowsFromPlan(plan: MaskPlan, matches: readonly MaterialMatch[] | undefined, table: BaseMaterialTable): MaskRow[] {
  return plan.components.map((component, label) => {
    const match = matches?.[label];
    return match === undefined
      ? { ...makeRow({ label, component, match: UNMATCHED, table }), matchKind: 'generic' as const }
      : makeRow({ label, component, match, table });
  });
}

/** Mask-mode R12: the plan's matches, or, when matching had not finished, the matches made now (null when they cannot be made: the rows then start at Generic). */
export async function resolvePlanMatches(plan: MaskPlan, matchNow: (components: readonly Component[]) => Promise<MaterialMatch[] | null>): Promise<MaterialMatch[] | undefined> {
  if (plan.matches !== undefined) return plan.matches;
  return (await matchNow(plan.components)) ?? undefined;
}

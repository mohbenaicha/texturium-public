import { DEFAULT_FEATHER, paletteForRecord, type BaseMaterialTable, type MaskRow, type MasksRecord, type MaterialMatch } from '../../materialMasks';
import type { MaskPlan } from '../../projects/records/maskPlanRecord';
import { buildRowsFromPlan } from './buildRowsFromPlan';
import type { MergedLabels } from './mergeLabels';

/**
 * Mask-mode R11 step 4, R12, R13: the core after a merge. A component the record already has keeps its row (edited roughness, metal, material, mixin, name); a new
 * component gets the row its plan matches give, at the label the merge assigned; the palette is the record palette for the number of rows; the feather stays.
 * With no `current` (a first bake, or Replace current masks) the rows are the plan's and the feather is the default.
 */
export function buildMergedCore(current: MasksRecord | null, merged: MergedLabels, plan: MaskPlan, matches: readonly MaterialMatch[] | undefined, table: BaseMaterialTable): MasksRecord {
  const fresh = buildRowsFromPlan(plan, matches, table);
  const kept = current?.rows ?? [];
  const added: MaskRow[] = [];
  merged.rowsOfSet.forEach((label, k) => {
    if (label >= kept.length) added.push({ ...fresh[k]!, label });
  });
  const rows = [...kept, ...added];
  return { source: 'model', palette: paletteForRecord(rows.length), feather: current?.feather ?? DEFAULT_FEATHER, rows };
}

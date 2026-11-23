import { MAX_RECORD_COLOURS, NONE_LABEL } from '../../materialMasks';

export interface MergeInput {
  record: { size: number; componentIds: readonly string[] } | null; // the project's current masks record, or null when there is none
  recordLabels: Uint8Array | null; // its labels, record.size squared
  setLabels: Uint8Array; // size squared: the set's label at a texel the bake touched, NONE_LABEL elsewhere
  plan: { components: ReadonlyArray<{ id: string }> };
  hiddenTexels: Uint8Array | null; // size squared, 1 = under a hidden triangle
  replaceCurrent: boolean;
  size: number;
}

export interface MergedLabels {
  labels: Uint8Array;
  componentIds: string[]; // one per label of the result
  rowsOfSet: number[]; // for the set's component k, its label (row) in the result
}

export type MergeOutcome = { ok: true; value: MergedLabels } | { ok: false; error: string };

// Mask-mode R11 steps 3 to 5, R13: the record's labels (nearest-resampled to the bake size) with the set's labels written over them, by component id.
export function mergeLabels(input: MergeInput): MergeOutcome {
  const { record, recordLabels, setLabels, plan, hiddenTexels, replaceCurrent, size } = input;
  const setIds = plan.components.map((component) => component.id);
  const merging = record !== null && recordLabels !== null && !replaceCurrent;
  const keptIds = merging ? record.componentIds : [];
  const rowOfId = new Map(keptIds.map((id, row) => [id, row]));
  const replaced = setIds.filter((id) => rowOfId.has(id)).length;
  if (keptIds.length - replaced + setIds.length > MAX_RECORD_COLOURS) {
    return { ok: false, error: `Too many materials: ${keptIds.length - replaced} + ${setIds.length} is more than ${MAX_RECORD_COLOURS}. Turn on Replace current masks.` };
  }

  const componentIds = [...keptIds];
  const rowsOfSet = setIds.map((id) => {
    const known = rowOfId.get(id);
    if (known !== undefined) return known;
    componentIds.push(id);
    return componentIds.length - 1;
  });

  const labels = new Uint8Array(size * size).fill(NONE_LABEL);
  if (merging) {
    const step = record.size;
    for (let y = 0; y < size; y += 1) {
      const sourceRow = Math.floor((y * step) / size) * step;
      for (let x = 0; x < size; x += 1) labels[y * size + x] = recordLabels[sourceRow + Math.floor((x * step) / size)]!;
    }
  }
  const replacedRows = new Set(rowsOfSet.filter((row) => row < keptIds.length));
  for (let texel = 0; texel < labels.length; texel += 1) {
    if (hiddenTexels?.[texel] === 1) continue; // a hidden texel keeps its starting label (R11 step 5)
    if (replacedRows.has(labels[texel]!)) labels[texel] = NONE_LABEL; // a re-baked component loses the texels it no longer reaches
    const label = setLabels[texel]!;
    if (label !== NONE_LABEL) labels[texel] = rowsOfSet[label]!;
  }
  return { ok: true, value: { labels, componentIds, rowsOfSet } };
}

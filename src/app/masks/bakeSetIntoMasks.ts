import { hasMix, type BakedMaps, type BaseMaterialTable, type PixelImage } from '../../materialMasks';
import { masksBlobKey, type ProjectMasksRecord } from '../../projects/records/projectMasksRecord';
import { resolvePlanMatches } from './buildRowsFromPlan';
import { buildMergedCore } from './buildMergedCore';
import { BAKE_FAILED, MASKS_NOT_SAVED, NOT_APPLIED, labelsImage, ownedWriterDeps, type BakeMasksInput, type MasksControllerPorts } from './masksControllerParts';
import { mergeLabels } from './mergeLabels';
import { writeOwnedPictures } from './ownedPictureWriter';

export type BakedSetOutcome =
  | { ok: false; error: string }
  | { ok: true; record: ProjectMasksRecord; labels: Uint8Array; maps: BakedMaps; grey: PixelImage | undefined; notice?: string };

/**
 * Mask-mode R11: merges the set's labels into `current` (or replaces it, plan.replaceCurrent), bakes on the start maps and writes the pictures, the labels and the record.
 * It holds no controller state: showing the result is the caller's. A failure of the merge, the match, the grey read or an encode rejects.
 */
export async function bakeSetIntoMasks(
  ports: MasksControllerPorts,
  current: { record: ProjectMasksRecord; labels: Uint8Array } | null,
  { setLabels, hiddenTexels, startMaps, size, plan, setId }: BakeMasksInput,
  table: BaseMaterialTable,
): Promise<BakedSetOutcome> {
  const record = current?.record ?? null;
  const replaceCurrent = plan.replaceCurrent === true;
  const merging = record !== null && !replaceCurrent;
  // R11 step 1: the result is at this bake's size, whatever size the record had (mergeLabels resamples the record's labels)
  const merged = mergeLabels({
    record: record === null ? null : { size: record.size, componentIds: record.componentIds },
    recordLabels: current?.labels ?? null,
    setLabels,
    plan,
    hiddenTexels,
    replaceCurrent,
    size,
  });
  if (!merged.ok) return { ok: false, error: merged.error };
  const matches = await resolvePlanMatches(plan, ports.matchNow);
  const core = buildMergedCore(merging ? record.core : null, merged.value, plan, matches, table);
  const base: BakedMaps = { rough: startMaps.rough, metal: startMaps.metal };
  const grey = hasMix(core.rows) ? ((await ports.loadGrey(plan.albedoPictureId, size)) ?? undefined) : undefined;
  let baked: BakedMaps;
  try {
    const mergedLabels = labelsImage(merged.value.labels, size);
    const coverage = ports.islandCoverage?.(size) ?? undefined; // R28: the gutter is recomputed from this bake
    baked = await ports.bake({ labels: mergedLabels, record: core, edges: 'clamp', base, ...(hiddenTexels === null ? {} : { keep: hiddenTexels }), ...(grey === undefined ? {} : { grey }), ...(coverage === undefined ? {} : { coverage }) });
  } catch {
    return { ok: false, error: BAKE_FAILED };
  }
  const ids = merging ? { rough: record.roughPictureId, metal: record.metalPictureId } : { rough: null, metal: null };
  const written = await writeOwnedPictures(ownedWriterDeps(ports), { setId, ids, maps: baked, applyTo: merging ? 'empty' : 'all' });
  if (!written.ok) return { ok: false, error: MASKS_NOT_SAVED };
  const next: ProjectMasksRecord = {
    setId, albedoPictureId: plan.albedoPictureId, size, labelsBlobKey: masksBlobKey(ports.newId()), roughPictureId: written.value.rough, metalPictureId: written.value.metal,
    componentIds: merged.value.componentIds, core, createdAt: ports.now(),
  };
  const saved = await ports.store.saveMasks(ports.projectId, next, await ports.encodeGrey(labelsImage(merged.value.labels, size)));
  if (!saved.ok) return { ok: false, error: MASKS_NOT_SAVED };
  return { ok: true, record: next, labels: merged.value.labels, maps: baked, grey, ...('notApplied' in written ? { notice: NOT_APPLIED } : {}) };
}

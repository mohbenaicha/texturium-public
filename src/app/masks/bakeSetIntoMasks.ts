import { hasMix, type BakedMaps, type BaseMaterialTable, type PixelImage } from '../../materialMasks';
import { masksBlobKey, type ProjectMasksRecord } from '../../projects/records/projectMasksRecord';
import { resolvePlanMatches } from './buildRowsFromPlan';
import { buildMergedCore } from './buildMergedCore';
import { BAKE_FAILED, MASKS_NOT_SAVED, NOT_APPLIED, labelsImage, ownedWriterDeps, type BakeMasksInput, type MasksControllerPorts } from './masksControllerParts';
import { mergeLabels } from './mergeLabels';
import { writeOwnedPictures } from './ownedPictureWriter';
import { resampleBytes } from './resampleBytes';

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
  const target = merging ? Math.max(size, record.size) : size; // R11 step 1: a merge never loses the record's resolution
  const bytesAt = (data: Uint8Array): Uint8Array => resampleBytes(data, size, target);
  const merged = mergeLabels({
    record: record === null ? null : { size: record.size, componentIds: record.componentIds },
    recordLabels: current?.labels ?? null,
    setLabels: bytesAt(setLabels),
    plan,
    hiddenTexels: hiddenTexels === null ? null : bytesAt(hiddenTexels),
    replaceCurrent,
    size: target,
  });
  if (!merged.ok) return { ok: false, error: merged.error };
  const matches = await resolvePlanMatches(plan, ports.matchNow);
  const core = buildMergedCore(merging ? record.core : null, merged.value, plan, matches, table);
  const base: BakedMaps = { rough: { ...startMaps.rough, width: target, height: target, data: bytesAt(startMaps.rough.data) }, metal: { ...startMaps.metal, width: target, height: target, data: bytesAt(startMaps.metal.data) } };
  const grey = hasMix(core.rows) ? ((await ports.loadGrey(plan.albedoPictureId, target)) ?? undefined) : undefined;
  let baked: BakedMaps;
  try {
    const mergedLabels = labelsImage(merged.value.labels, target);
    const keepTexels = hiddenTexels === null ? undefined : bytesAt(hiddenTexels);
    const coverage = ports.islandCoverage?.(target) ?? undefined; // R28: the gutter is recomputed from this bake
    baked = await ports.bake({ labels: mergedLabels, record: core, edges: 'clamp', base, ...(keepTexels === undefined ? {} : { keep: keepTexels }), ...(grey === undefined ? {} : { grey }), ...(coverage === undefined ? {} : { coverage }) });
  } catch {
    return { ok: false, error: BAKE_FAILED };
  }
  const ids = merging ? { rough: record.roughPictureId, metal: record.metalPictureId } : { rough: null, metal: null };
  const written = await writeOwnedPictures(ownedWriterDeps(ports), { setId, ids, maps: baked, applyTo: merging ? 'empty' : 'all' });
  if (!written.ok) return { ok: false, error: MASKS_NOT_SAVED };
  const next: ProjectMasksRecord = {
    setId, albedoPictureId: plan.albedoPictureId, size: target, labelsBlobKey: masksBlobKey(ports.newId()), roughPictureId: written.value.rough, metalPictureId: written.value.metal,
    componentIds: merged.value.componentIds, core, createdAt: ports.now(),
  };
  const saved = await ports.store.saveMasks(ports.projectId, next, await ports.encodeGrey(labelsImage(merged.value.labels, target)));
  if (!saved.ok) return { ok: false, error: MASKS_NOT_SAVED };
  return { ok: true, record: next, labels: merged.value.labels, maps: baked, grey, ...('notApplied' in written ? { notice: NOT_APPLIED } : {}) };
}

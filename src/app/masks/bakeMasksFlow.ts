import type { RunError } from '../../generation';
import type { BakeResult } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { labelsFromBake } from './labelsFromBake';
import type { BakeMasksInput, MasksController } from './MasksController';

export interface BakeMasksDeps {
  store: Pick<ProjectStore, 'markSetBaked'>;
  masks: Pick<MasksController, 'bake'> | undefined;
  readStartMaps: ((size: number) => Promise<BakeMasksInput['startMaps']>) | undefined; // the rough and metal images in force, at the bake size (textures R24)
  hiddenTexels: Uint8Array | null; // from the toolbar's bake: 1 under a hidden triangle
}

export type BakeMasksOutcome = { ok: true; notice?: string } | { ok: false; error: RunError };

const failure = (message: string, retryable = true): BakeMasksOutcome => ({ ok: false, error: { category: 'storage-failed', retryable, message } });

/**
 * Mask-mode R11-R16: Bake masks. The texels the bake touched are read as the set's labels (an exact palette read and one majority pass; the others are NONE_LABEL), the masks
 * controller merges them into the project's masks (or replaces them), bakes on the maps in force and stores the pictures, the labels file and the record, and the set is marked
 * baked. A merge that is refused (more than 32 materials) leaves everything as it was. A set that cannot be marked is not a failure: the masks are stored and the projection closes.
 */
export async function bakeMasksFlow(set: SavedSetRecord, bake: BakeResult, { store, masks, readStartMaps, hiddenTexels }: BakeMasksDeps): Promise<BakeMasksOutcome> {
  const plan = set.maskPlan;
  if (plan === undefined || masks === undefined || readStartMaps === undefined) return failure('The masks cannot be baked here.', false);
  const setLabels = labelsFromBake(bake.pixels, bake.touched, bake.sizePx, plan.palette);
  let startMaps: BakeMasksInput['startMaps'];
  try {
    startMaps = await readStartMaps(bake.sizePx);
  } catch {
    return failure('The current roughness and metal images could not be read.');
  }
  const merged = await masks.bake({ setLabels, hiddenTexels, startMaps, size: bake.sizePx, plan, setId: set.id });
  if (!merged.ok) return failure(merged.error);
  await store.markSetBaked(set.id, bake.sizePx); // the masks are stored; a set that cannot be marked only misses its marker
  return merged.notice === undefined ? { ok: true } : { ok: true, notice: merged.notice };
}

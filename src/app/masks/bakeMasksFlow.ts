import type { RunError } from '../../generation';
import type { BakeResult } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { labelsFromBake } from './labelsFromBake';
import type { MasksController } from './MasksController';

export interface BakeMasksDeps {
  store: Pick<ProjectStore, 'markSetBaked'>;
  masks: Pick<MasksController, 'replace'> | undefined;
}

export type BakeMasksOutcome = { ok: true; notice?: string } | { ok: false; error: RunError };

const failure = (message: string, retryable = true): BakeMasksOutcome => ({ ok: false, error: { category: 'storage-failed', retryable, message } });

/**
 * Mask-mode R11-R16: Bake masks. The bake's texels are read as labels (an exact palette read and one majority pass), the masks controller makes the rows, the two owned
 * pictures, the labels file and the record, and the set is marked baked. A set that cannot be marked is not a failure: the masks are stored and the projection closes.
 */
export async function bakeMasksFlow(set: SavedSetRecord, bake: BakeResult, { store, masks }: BakeMasksDeps): Promise<BakeMasksOutcome> {
  const plan = set.maskPlan;
  if (plan === undefined || masks === undefined) return failure('The masks cannot be baked here.', false);
  const labels = labelsFromBake(bake.pixels, bake.sizePx, plan.palette);
  const replaced = await masks.replace({ labels, size: bake.sizePx, plan, setId: set.id });
  if (!replaced.ok) return failure(replaced.error);
  await store.markSetBaked(set.id, bake.sizePx); // the masks are stored; a set that cannot be marked only misses its marker
  return replaced.notice === undefined ? { ok: true } : { ok: true, notice: replaced.notice };
}

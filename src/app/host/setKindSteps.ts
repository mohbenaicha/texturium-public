import type { RunError } from '../../generation';
import { type BakeResult, type createSession, type ProjectionSession, type ProjectionSetRecord } from '../../projection/engine';
import type { SavedSetRecord, SetKind } from '../../projects/records/savedSetRecord';
import { DEFAULT_TEXTURE_SIZE } from '../../textureSize/textureSize';
import { runErrorFromStore } from '../generateRunErrors';
import { bakeMasksFlow } from '../masks/bakeMasksFlow';
import type { StartImage } from './buildAlbedoStart';
import type { EnterSetDeps, StartHandoverDeps } from './enterSetFlow';
import { computeBakeSizePx } from './hostState';
import type { LeaveContext, LeaveDeps } from './leaveSetFlow';
import { pickUnderlayPicture } from './pickUnderlayPicture';

// What differs by set kind in the app host: one row per kind. The flows that use a row keep the order and the error handling.

/** What follows the brush tiles in `createSession`: nothing, or the progress hooks and the options. */
type CreateSessionTail = [hooks?: Parameters<typeof createSession>[5], options?: Parameters<typeof createSession>[6]];

export interface SetEntry {
  engineSet: ProjectionSetRecord;
  sessionTail: CreateSessionTail;
  releaseUnused: () => void; // when no session results: closes what was read for it
}

export type BakedSet = Pick<LeaveContext, 'set'> & { bake: BakeResult; hiddenTexels: LeaveContext['hiddenTexels'] | undefined };

type StoreBakeOutcome = { ok: true; notice?: string } | { ok: false; error: RunError };

export interface SetKindSteps {
  prepareEntry: (projectId: string, set: SavedSetRecord, deps: EnterSetDeps) => Promise<SetEntry>;
  handStart: (set: SavedSetRecord, session: ProjectionSession, deps: StartHandoverDeps) => Promise<void>; // may throw: the caller swallows it
  storeBake: (baked: BakedSet, deps: LeaveDeps) => Promise<StoreBakeOutcome>;
  confirmsReplace: (set: SavedSetRecord) => boolean; // asked before a Bake
  describeRow: (set: SavedSetRecord) => { mark: string; detail: string } | null; // what the saved list adds to the row
}

const NOT_APPLIED = 'The bake was saved but could not be applied. Apply it from the Materials tab.';

// mask-mode R9: the albedo picture shown under a mask set, or undefined when there is no single albedo or its file cannot be read (the set still opens).
async function readUnderlay(projectId: string, deps: EnterSetDeps): Promise<ImageBitmap | undefined> {
  const project = await deps.store.loadProject(projectId);
  if (!project.ok) return undefined;
  const picture = pickUnderlayPicture(project.value, deps.materials ?? []);
  if (picture === null) return undefined;
  try {
    const blob = await deps.store.readBlob(projectId, picture.blobKey);
    return blob === null ? undefined : await deps.decodeImage(blob);
  } catch {
    return undefined;
  }
}

// Mode R32, textures R12: the bake as an albedo picture, applied to every material.
async function saveBakeFlow(set: SavedSetRecord, bake: BakeResult, deps: LeaveDeps): Promise<StoreBakeOutcome> {
  let png: Blob;
  try {
    png = await deps.encodePng(bake);
  } catch (error) {
    return { ok: false, error: { category: 'engine', retryable: true, message: 'The baked texture could not be encoded.', details: error instanceof Error ? error.message : String(error) } };
  }
  const stored = await deps.store.saveBake(set.id, png, bake.sizePx);
  if (!stored.ok) return { ok: false, error: runErrorFromStore(stored.error) };
  const targets = deps.materials?.map((material) => ({ materialIndex: material.index, materialName: material.name }));
  const applied = targets === undefined ? null : await deps.store.applyPicture(set.projectId, stored.value.id, targets);
  return applied === null || !applied.ok ? { ok: true, notice: NOT_APPLIED } : { ok: true };
}

const albedoSteps: SetKindSteps = {
  prepareEntry: async (_projectId, set) => ({ engineSet: set, sessionTail: [], releaseUnused: () => undefined }),
  // Engine R56: the resident start. A read that fails sets none.
  async handStart(_set, session, deps) {
    if (deps.readAlbedoStart === undefined) return;
    let start: StartImage | null = null;
    try {
      start = await deps.readAlbedoStart(computeBakeSizePx(deps.textureSizePx ?? DEFAULT_TEXTURE_SIZE, deps.renderer.capabilities.maxTextureSize));
    } catch {
      start = null;
    }
    session.setStart(start);
  },
  storeBake: ({ set, bake }, deps) => saveBakeFlow(set, bake, deps),
  confirmsReplace: () => false,
  describeRow: () => null,
};

const maskSteps: SetKindSteps = {
  async prepareEntry(projectId, set, deps) {
    const underlay = await readUnderlay(projectId, deps);
    return {
      engineSet: { ...set, palette: set.maskPlan?.palette ?? [] },
      sessionTail: [{}, underlay ? { underlay } : undefined],
      releaseUnused: () => underlay?.close(),
    };
  },
  // Engine R57: the existing labels for the Existing masks view.
  async handStart(_set, session, deps) {
    const labels = (await deps.readExistingLabels?.()) ?? null;
    if (labels !== null) session.setExistingLabels(labels);
  },
  // mask-mode R11: the bake becomes masks, not an albedo picture.
  storeBake: ({ set, bake, hiddenTexels }, deps) =>
    bakeMasksFlow(set, bake, { store: deps.store, masks: deps.masks, readStartMaps: deps.readStartMaps, hiddenTexels: hiddenTexels ?? null }),
  confirmsReplace: (set) => set.maskPlan?.replaceCurrent === true,
  describeRow: (set) => ({ mark: 'Mask', detail: `${set.maskPlan?.components.length ?? 0} materials` }),
};

export const SET_KIND_STEPS: Readonly<Record<SetKind, SetKindSteps>> = { albedo: albedoSteps, mask: maskSteps };

/** The row of a set. A record with no kind is an albedo set, as the engine reads it. */
export const setKindStepsOf = (set: Pick<SavedSetRecord, 'kind'>): SetKindSteps => SET_KIND_STEPS[set.kind ?? 'albedo'];

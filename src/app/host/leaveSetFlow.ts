import type { RunError } from '../../generation';
import type { BakeResult, ProjectionSession } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { ModelMaterialRecord } from '../../viewport';
import { runErrorFromEngine, runErrorFromStore } from '../generateRunErrors';
import type { BakeMasksDeps } from '../masks/bakeMasksFlow';
import type { SetAutosave } from './setAutosave';
import { setKindStepsOf } from './setKindSteps';

export interface LeaveContext {
  set: SavedSetRecord;
  session: Pick<ProjectionSession, 'exportState' | 'dispose' | 'settling' | 'settled'>;
  autosave: SetAutosave;
  bake?: BakeResult; // the toolbar's bake, for a Bake
  hiddenTexels?: Uint8Array | null; // what the toolbar passed to the bake: 1 under a hidden triangle (mask-mode R11)
}

export interface LeaveDeps {
  store: Pick<ProjectStore, 'saveBake' | 'applyPicture' | 'markSetBaked'>;
  encodePng: (result: BakeResult) => Promise<Blob>;
  materials: readonly ModelMaterialRecord[] | null; // the shown model's materials, for applying the bake; null: no model is shown
  masks?: BakeMasksDeps['masks']; // the project's masks controller: a Bake masks hands it the labels (mask-mode R11)
  readStartMaps?: BakeMasksDeps['readStartMaps']; // the roughness and metal images in force at the bake size (mask-mode R14)
}

type LeaveOutcome = { ok: true; notice?: string } | { ok: false; error: RunError };

const failure = (error: RunError): LeaveOutcome => ({ ok: false, error });

// Mode R32, textures R12: saves, then leaves. The session is disposed only after everything has been stored, so a failure at any step leaves it open to retry.
// The bake is stored as a picture and then applied to every material, in two steps: if the second fails the picture is safe in Previously generated and the outcome carries a notice.
export async function runLeaveSet(kind: 'exit' | 'bake', context: LeaveContext, deps: LeaveDeps): Promise<LeaveOutcome> {
  const { set, session, autosave } = context;
  if (session.settling) await session.settled(); // engine R69: the state is whole only once a release's tiles are back
  const noted = autosave.noteEdited(set.id, session);
  if (!noted.ok) return failure(runErrorFromEngine(noted.error));
  const flushed = await autosave.flush();
  if (!flushed.ok) return failure(runErrorFromStore(flushed.error));

  let notice: string | undefined;
  if (kind === 'bake') {
    if (context.bake === undefined) return failure({ category: 'engine', retryable: false, message: 'There is no bake to store.' });
    const baked = await setKindStepsOf(set).storeBake({ set, bake: context.bake, hiddenTexels: context.hiddenTexels }, deps);
    if (!baked.ok) return failure(baked.error);
    notice = baked.notice;
  }
  session.dispose();
  autosave.dispose();
  return notice === undefined ? { ok: true } : { ok: true, notice };
}

// Mode R32 "Leave without saving": after the person confirmed, whatever is not stored is dropped.
export function runDiscardSet({ session, autosave }: Pick<LeaveContext, 'session' | 'autosave'>): void {
  session.dispose();
  autosave.dispose();
}

// Mode R34: the project is closing. The state moves into the saver and the session is disposed at once, so the next project can open a set;
// the write finishes in the background and the saver is dropped after it has settled. Nothing is awaited before the state is read: the
// viewport drops the graphics context as the project closes, and the engine brings a release on its way across at once (engine R70).
export async function runSwitchAway({ set, session, autosave }: Omit<LeaveContext, 'bake'>, reportFull: () => void): Promise<void> {
  autosave.noteEdited(set.id, session); // a session that cannot export has nothing new to queue
  session.dispose();
  const flushed = await autosave.flush();
  if (!flushed.ok) reportFull();
  autosave.dispose();
}

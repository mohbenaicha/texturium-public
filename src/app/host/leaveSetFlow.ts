import type { RunError } from '../../generation';
import type { BakeResult, ProjectionSession } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { runErrorFromEngine, runErrorFromStore } from '../generateRunErrors';
import type { SetAutosave } from './setAutosave';

export interface LeaveContext {
  set: SavedSetRecord;
  session: Pick<ProjectionSession, 'exportState' | 'dispose'>;
  autosave: SetAutosave;
  bake?: BakeResult; // the toolbar's bake, for a Bake
}

export interface LeaveDeps {
  store: Pick<ProjectStore, 'saveBake'>;
  encodePng: (result: BakeResult) => Promise<Blob>;
}

export type LeaveOutcome = { ok: true } | { ok: false; error: RunError };

const failure = (error: RunError): LeaveOutcome => ({ ok: false, error });

// Mode R32: saves, then leaves. The session is disposed only after everything has been stored, so a failure at any step leaves it open to retry.
export async function runLeaveSet(kind: 'exit' | 'bake', context: LeaveContext, deps: LeaveDeps): Promise<LeaveOutcome> {
  const { set, session, autosave } = context;
  const noted = autosave.noteEdited(set.id, session);
  if (!noted.ok) return failure(runErrorFromEngine(noted.error));
  const flushed = await autosave.flush();
  if (!flushed.ok) return failure(runErrorFromStore(flushed.error));

  if (kind === 'bake') {
    if (context.bake === undefined) return failure({ category: 'engine', retryable: false, message: 'There is no bake to store.' });
    let png: Blob;
    try {
      png = await deps.encodePng(context.bake);
    } catch (error) {
      return failure({ category: 'engine', retryable: true, message: 'The baked texture could not be encoded.', details: error instanceof Error ? error.message : String(error) });
    }
    const stored = await deps.store.saveBake(set.id, png, context.bake.sizePx);
    if (!stored.ok) return failure(runErrorFromStore(stored.error));
  }
  session.dispose();
  autosave.dispose();
  return { ok: true };
}

// Mode R32 "Leave without saving": after the person confirmed, whatever is not stored is dropped.
export function runDiscardSet({ session, autosave }: Pick<LeaveContext, 'session' | 'autosave'>): void {
  session.dispose();
  autosave.dispose();
}

// Mode R34: the project is closing. The state moves into the saver and the session is disposed at once, so the next project can open a set;
// the write finishes in the background and the saver is dropped after it has settled.
export async function runSwitchAway({ set, session, autosave }: Omit<LeaveContext, 'bake'>, reportFull: () => void): Promise<void> {
  autosave.noteEdited(set.id, session); // a session that cannot export has nothing new to queue
  session.dispose();
  const flushed = await autosave.flush();
  if (!flushed.ok) reportFull();
  autosave.dispose();
}

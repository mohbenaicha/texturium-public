import { engineFailure, type EngineError } from '../errors';
import type { SessionPhase } from './sessionTypes';

// The phase of one session and the moves between phases (contracts.md, phases). Each move checks where it comes from, so a late
// answer (the end of a bake after the context was lost, a rebuild that finishes after dispose) cannot undo a newer phase.
export class SessionLifecycle {
  private current: SessionPhase = 'ready';

  get phase(): SessionPhase {
    return this.current;
  }

  // The phase as it is now: other code (a context-lost event, dispose) can change it while an await or a long call is running.
  is(phase: SessionPhase): boolean {
    return this.current === phase;
  }

  // Not disposed and not waiting for a rebuild. Edits are allowed while a bake runs.
  checkUsable(): { ok: false; error: EngineError } | undefined {
    if (this.current === 'disposed') return engineFailure('aborted', 'The projection session was disposed.');
    if (this.current === 'rebuilding') return engineFailure('context-lost', 'The graphics context was lost; the session is waiting for rebuild().');
    return undefined;
  }

  // ready -> baking. Refused when unusable or when a bake is already running (the only exclusive phase).
  beginBake(): { ok: false; error: EngineError } | undefined {
    const blocked = this.checkUsable();
    if (blocked) return blocked;
    if (this.current === 'baking') return engineFailure('internal', 'A bake is already running.');
    this.current = 'baking';
    return undefined;
  }

  // baking -> ready; any other phase (the context was lost meanwhile, or the session was disposed) is kept.
  endBake(): void {
    if (this.current === 'baking') this.current = 'ready';
  }

  // Any live phase -> rebuilding: the context was lost, or a rebuild starts.
  enterRebuilding(): void {
    if (this.current !== 'disposed') this.current = 'rebuilding';
  }

  // rebuilding -> ready.
  finishRebuild(): void {
    if (this.current === 'rebuilding') this.current = 'ready';
  }

  // Any phase -> disposed, for good.
  close(): void {
    this.current = 'disposed';
  }
}

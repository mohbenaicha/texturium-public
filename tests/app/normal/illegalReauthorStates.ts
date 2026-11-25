import { clampReauthorParams } from '../../../src/normalRecipe/clampReauthorParams';
import type { ReauthorState } from '../../../src/app/normal/reauthorTypes';

/** The illegal combinations of normal-reauthor architecture.md; null when the state is legal. */
export function findIllegalReauthorState(state: ReauthorState): string | null {
  const idleAndClean = state.running === null && state.waiting === null && state.save === 'clean' && state.closing === 'none' && !state.cancelled && !state.writeError;
  if (state.phase === 'closed' && !idleAndClean) return 'closed with work, a save, a closing request, a cancel or a write error';
  if (state.waiting !== null && state.running === null) return 'waiting without a running job';
  if (state.running !== null && state.runningParams === null) return 'a running job without its params';
  if ((state.save === 'writing' || state.save === 'writingDirty') && state.phase !== 'open') return 'writing outside an open panel';
  if (state.cancelled && state.phase !== 'loading') return 'cancelled outside loading';
  if (state.closing !== 'none' && state.phase !== 'open') return 'closing outside an open panel';
  if (state.phase === 'loading' && (state.running !== null || state.save !== 'clean')) return 'loading with work';
  for (const params of [state.draft, state.applied, state.saved]) if (JSON.stringify(clampReauthorParams(params)) !== JSON.stringify(params)) return 'params outside their ranges';
  return null;
}

// normal-reauthor architecture.md: the state, events and effects of the panel's state machine. No DOM, no store.
import { DEFAULT_PARAMS, type ReauthorParams } from '../../normalRecipe/reauthorParams';

export interface ReauthorState {
  phase: 'closed' | 'loading' | 'open';
  cancelled: boolean; // a Close or Discard arrived while loading
  closing: 'none' | 'close' | 'flush';
  draft: ReauthorParams; // the sliders as dragged
  applied: ReauthorParams; // what the viewport shows
  saved: ReauthorParams; // what the store holds (or the adopted defaults)
  running: number | null; // id of the job in the worker
  runningParams: ReauthorParams | null;
  waiting: ReauthorParams | null; // at most one
  nextJobId: number;
  save: 'clean' | 'dirty' | 'writing' | 'writingDirty';
  writeError: boolean; // "not saved" was shown and no write has succeeded since
}

export type ReauthorEvent =
  | { kind: 'Open'; allowed: boolean }
  | { kind: 'Loaded'; ok: true; params: ReauthorParams }
  | { kind: 'Loaded'; ok: false }
  | { kind: 'Drag'; values: Partial<ReauthorParams> }
  | { kind: 'Release'; values: Partial<ReauthorParams> }
  | { kind: 'Reset' }
  | { kind: 'JobDone'; jobId: number }
  | { kind: 'JobFailed'; jobId: number }
  | { kind: 'SaveTimer' }
  | { kind: 'SaveDone'; written: ReauthorParams }
  | { kind: 'SaveFailed' }
  | { kind: 'Close' }
  | { kind: 'Flush' }
  | { kind: 'Discard'; reason: 'deleted' | 'unloaded' };

export type ReauthorEffect =
  | { kind: 'load' }
  | { kind: 'post'; params: ReauthorParams; jobId: number }
  | { kind: 'showPixels' }
  | { kind: 'arm' }
  | { kind: 'cancelTimer' }
  | { kind: 'write'; params: ReauthorParams }
  | { kind: 'abortWorker' }
  | { kind: 'resync' }
  | { kind: 'release' }
  | { kind: 'resolveFlush' }
  | { kind: 'notify'; message: string };

export const MESSAGE_FILE_MISSING = 'The normal map file is missing.';
export const MESSAGE_DELETED = 'The normal map was deleted.';
export const MESSAGE_NOT_UPDATED = 'The normal map could not be updated.';
export const MESSAGE_NOT_SAVED = 'The normal map is not saved.';

export function initialReauthorState(): ReauthorState {
  return {
    phase: 'closed',
    cancelled: false,
    closing: 'none',
    draft: DEFAULT_PARAMS,
    applied: DEFAULT_PARAMS,
    saved: DEFAULT_PARAMS,
    running: null,
    runningParams: null,
    waiting: null,
    nextJobId: 1,
    save: 'clean',
    writeError: false,
  };
}

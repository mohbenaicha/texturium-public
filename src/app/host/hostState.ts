import type { RunError } from '../../generation';
import type { BakeResult, ProjectionSession } from '../../projection/engine';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { SavedSetRow } from './loadSavedSetRows';

export interface OpenSet {
  set: SavedSetRecord;
  session: ProjectionSession;
}

// What a retry needs after a leave failed (mode R32).
export interface LeaveFailure {
  kind: 'exit' | 'bake';
  bake?: BakeResult;
  error: RunError;
}

export interface HostState {
  rows: SavedSetRow[];
  open: OpenSet | null;
  busy: boolean; // an Enter, a leave or a set delete is running
  entering: boolean; // the Enter part of busy: the set is being built (viewport-layout R35)
  enterError: RunError | null; // shown in the saved-sets list (a failed entry or a failed delete)
  leaveFailure: LeaveFailure | null; // shown over the viewport with Retry
  modeError: string | null; // an engine error the open mode reported (a failed stroke or bake)
}

type HostAction =
  | { type: 'rows-loaded'; rows: SavedSetRow[] }
  | { type: 'entering' }
  | { type: 'entered'; set: SavedSetRecord; session: ProjectionSession }
  | { type: 'enter-failed'; error: RunError }
  | { type: 'deleting' }
  | { type: 'deleted' }
  | { type: 'leaving' }
  | { type: 'leave-failed'; kind: 'exit' | 'bake'; bake?: BakeResult; error: RunError }
  | { type: 'left' }
  | { type: 'mode-error'; message: string }
  | { type: 'reset' }; // the project was left: nothing of it stays

export const initialHostState: HostState = { rows: [], open: null, busy: false, entering: false, enterError: null, leaveFailure: null, modeError: null };

// Mode R33: why Enter is off, or null when it is on. Read-only comes first: waiting would not help.
export function describeEnterAvailability({ canWrite, busy }: { canWrite: boolean; busy: boolean }): string | null {
  if (!canWrite) return 'This project is open in another tab.';
  if (busy) return 'Wait for the current task to finish.';
  return null;
}

// Mode R32, projects R18: the bake is the project's texture size, kept within what the renderer can hold.
export function computeBakeSizePx(textureSizePx: number, maxTextureSize: number): number {
  return Math.min(textureSizePx, maxTextureSize);
}

export function reduceHostState(state: HostState, action: HostAction): HostState {
  switch (action.type) {
    case 'rows-loaded':
      return { ...state, rows: action.rows };
    case 'entering':
      return { ...state, busy: true, entering: true, enterError: null };
    case 'entered':
      return { ...state, busy: false, entering: false, open: { set: action.set, session: action.session }, modeError: null };
    case 'enter-failed':
      return { ...state, busy: false, entering: false, enterError: action.error };
    case 'deleting':
      return { ...state, busy: true, enterError: null };
    case 'deleted':
      return { ...state, busy: false };
    case 'leaving':
      return { ...state, busy: true, leaveFailure: null };
    case 'leave-failed':
      return { ...state, busy: false, leaveFailure: { kind: action.kind, ...(action.bake === undefined ? {} : { bake: action.bake }), error: action.error } };
    case 'left':
      return { ...state, busy: false, open: null, leaveFailure: null, modeError: null };
    case 'mode-error':
      return { ...state, modeError: action.message };
    case 'reset':
      return initialHostState;
  }
}

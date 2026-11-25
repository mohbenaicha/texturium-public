// normal-reauthor architecture.md T1-T31: the panel's transition table as a pure, total function. No DOM, no store, no timers: it returns the effects for the session to run.
import { clampReauthorParams } from '../../normalRecipe/clampReauthorParams';
import { isSameParams, type ReauthorParams } from '../../normalRecipe/reauthorParams';
import {
  MESSAGE_DELETED,
  MESSAGE_FILE_MISSING,
  MESSAGE_NOT_SAVED,
  MESSAGE_NOT_UPDATED,
  initialReauthorState,
  type ReauthorEffect,
  type ReauthorEvent,
  type ReauthorState,
} from './reauthorTypes';

export interface ReauthorStep {
  state: ReauthorState;
  effects: ReauthorEffect[];
}

const unchanged = (state: ReauthorState): ReauthorStep => ({ state, effects: [] });

/** Moves a closing or flushing panel toward its end: wait for jobs, write what is dirty, then close or resolve. */
function advance(step: ReauthorStep): ReauthorStep {
  const { state, effects } = step;
  if (state.closing === 'none' || state.running !== null || state.waiting !== null) return step;
  if (state.save === 'dirty') return { state: { ...state, save: 'writing' }, effects: [...effects, { kind: 'cancelTimer' }, { kind: 'write', params: state.applied }] };
  if (state.save !== 'clean') return step;
  if (state.closing === 'close') return { state: initialReauthorState(), effects: [...effects, { kind: 'release' }] };
  return { state: { ...state, closing: 'none' }, effects: [...effects, { kind: 'resolveFlush' }] };
}

/** T9-T13: start a job, queue the values, or do nothing. */
function releaseValues(state: ReauthorState, values: ReauthorParams): ReauthorStep {
  if (state.running === null) {
    if (isSameParams(values, state.applied)) return unchanged({ ...state, draft: state.applied });
    return {
      state: { ...state, draft: values, running: state.nextJobId, runningParams: values, nextJobId: state.nextJobId + 1 },
      effects: [{ kind: 'post', params: values, jobId: state.nextJobId }],
    };
  }
  const waiting = isSameParams(values, state.runningParams!) ? null : values;
  return unchanged({ ...state, draft: values, waiting });
}

function reduceOpen(state: ReauthorState, event: ReauthorEvent): ReauthorStep {
  const settled = state.closing === 'none';
  switch (event.kind) {
    case 'Drag':
      return settled ? unchanged({ ...state, draft: clampReauthorParams({ ...state.draft, ...event.values }) }) : unchanged(state);
    case 'Release':
      return settled ? releaseValues(state, clampReauthorParams({ ...state.draft, ...event.values })) : unchanged(state);
    case 'Reset':
      return settled ? releaseValues(state, state.saved) : unchanged(state);
    case 'JobDone': {
      if (event.jobId !== state.running) return unchanged(state);
      let next: ReauthorState = {
        ...state,
        applied: state.runningParams!,
        save: state.save === 'clean' || state.save === 'dirty' ? 'dirty' : 'writingDirty',
        running: null,
        runningParams: null,
      };
      const effects: ReauthorEffect[] = [{ kind: 'showPixels' }];
      if (state.waiting !== null) {
        next = { ...next, running: state.nextJobId, runningParams: state.waiting, waiting: null, nextJobId: state.nextJobId + 1 };
        effects.push({ kind: 'post', params: state.waiting, jobId: state.nextJobId });
      }
      if (settled) effects.push({ kind: 'arm' });
      return advance({ state: next, effects });
    }
    case 'JobFailed':
      if (event.jobId !== state.running) return unchanged(state);
      return advance({ state: { ...state, running: null, runningParams: null, waiting: null, draft: state.applied }, effects: [{ kind: 'notify', message: MESSAGE_NOT_UPDATED }] });
    case 'SaveTimer':
      if (!settled || state.save !== 'dirty') return unchanged(state);
      return { state: { ...state, save: 'writing' }, effects: [{ kind: 'write', params: state.applied }] };
    case 'SaveDone': {
      if (state.save !== 'writing' && state.save !== 'writingDirty') return unchanged(state);
      const next: ReauthorState = { ...state, save: state.save === 'writing' ? 'clean' : 'dirty', saved: event.written, writeError: false };
      return advance({ state: next, effects: state.save === 'writingDirty' && settled ? [{ kind: 'arm' }] : [] });
    }
    case 'SaveFailed': {
      if (state.save !== 'writing' && state.save !== 'writingDirty') return unchanged(state);
      const effects: ReauthorEffect[] = state.writeError ? [] : [{ kind: 'notify', message: MESSAGE_NOT_SAVED }];
      if (state.closing === 'close') return { state: initialReauthorState(), effects: [...effects, { kind: 'resync' }, { kind: 'release' }] };
      const next: ReauthorState = { ...state, save: 'dirty', writeError: true };
      if (state.closing === 'flush') return { state: { ...next, closing: 'none' }, effects: [...effects, { kind: 'resolveFlush' }] };
      return { state: next, effects };
    }
    case 'Close':
      return state.closing === 'close' ? unchanged(state) : advance(unchangedWith(state, { closing: 'close' }));
    case 'Flush':
      return settled ? advance(unchangedWith(state, { closing: 'flush' })) : unchanged(state);
    case 'Discard':
      return { state: initialReauthorState(), effects: [{ kind: 'cancelTimer' }, { kind: 'abortWorker' }, { kind: 'release' }, ...(event.reason === 'deleted' ? [{ kind: 'notify', message: MESSAGE_DELETED } as const] : [])] };
    default:
      return unchanged(state);
  }
}

const unchangedWith = (state: ReauthorState, change: Partial<ReauthorState>): ReauthorStep => ({ state: { ...state, ...change }, effects: [] });

function reduceLoading(state: ReauthorState, event: ReauthorEvent): ReauthorStep {
  switch (event.kind) {
    case 'Loaded':
      if (state.cancelled) return { state: initialReauthorState(), effects: [{ kind: 'release' }] };
      if (!event.ok) return { state: initialReauthorState(), effects: [{ kind: 'release' }, { kind: 'notify', message: MESSAGE_FILE_MISSING }] };
      return unchanged({ ...state, phase: 'open', draft: event.params, applied: event.params, saved: event.params });
    case 'Close':
      return unchanged({ ...state, cancelled: true });
    case 'Discard':
      return { state: { ...state, cancelled: true }, effects: event.reason === 'deleted' ? [{ kind: 'notify', message: MESSAGE_DELETED }] : [] };
    case 'Flush':
      return { state, effects: [{ kind: 'resolveFlush' }] };
    default:
      return unchanged(state);
  }
}

export function reauthorReducer(state: ReauthorState, event: ReauthorEvent): ReauthorStep {
  switch (state.phase) {
    case 'closed':
      if (event.kind === 'Open' && event.allowed) return { state: { ...state, phase: 'loading' }, effects: [{ kind: 'load' }] };
      return event.kind === 'Flush' ? { state, effects: [{ kind: 'resolveFlush' }] } : unchanged(state);
    case 'loading':
      return reduceLoading(state, event);
    case 'open':
      return reduceOpen(state, event);
  }
}

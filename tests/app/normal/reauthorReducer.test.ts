import { describe, expect, it } from 'vitest';
import type { ReauthorParams } from '../../../src/normalRecipe/reauthorParams';
import { reauthorReducer } from '../../../src/app/normal/reauthorReducer';
import { initialReauthorState, type ReauthorEvent, type ReauthorState } from '../../../src/app/normal/reauthorTypes';
import { findIllegalReauthorState } from './illegalReauthorStates';

const A: ReauthorParams = { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 0 };
const B: ReauthorParams = { slopeDeg: 60, seamRadius: 8, seamFlatten: 50, sharpness: 0 };
const C: ReauthorParams = { slopeDeg: 30, seamRadius: 2, seamFlatten: 0, sharpness: 0 };
const D: ReauthorParams = { slopeDeg: 80, seamRadius: 16, seamFlatten: 10, sharpness: 0 };

const MISSING = 'The normal map file is missing.';
const DELETED = 'The normal map was deleted.';
const NOT_UPDATED = 'The normal map could not be updated.';
const NOT_SAVED = 'The normal map is not saved.';

const open = (over: Partial<ReauthorState> = {}): ReauthorState => ({ ...initialReauthorState(), phase: 'open', draft: A, applied: A, saved: A, ...over });
const loading = (over: Partial<ReauthorState> = {}): ReauthorState => ({ ...initialReauthorState(), phase: 'loading', ...over });
const step = (state: ReauthorState, event: ReauthorEvent) => reauthorReducer(state, event);
const kinds = (effects: readonly { kind: string }[]): string[] => effects.map((effect) => effect.kind);

describe('reauthorReducer: opening and loading', () => {
  it('normal-reauthor T1 an allowed Open from closed starts loading and asks to load', () => {
    const { state, effects } = step(initialReauthorState(), { kind: 'Open', allowed: true });
    expect(state.phase).toBe('loading');
    expect(effects).toEqual([{ kind: 'load' }]);
  });

  it('normal-reauthor T2 a refused Open changes nothing', () => {
    const before = initialReauthorState();
    expect(step(before, { kind: 'Open', allowed: false })).toEqual({ state: before, effects: [] });
  });

  it('normal-reauthor T3 Loaded(ok) opens the panel with draft, applied and saved set to the loaded params, and shows nothing', () => {
    const { state, effects } = step(loading(), { kind: 'Loaded', ok: true, params: B });
    expect(state).toMatchObject({ phase: 'open', draft: B, applied: B, saved: B, running: null, waiting: null, save: 'clean', closing: 'none', writeError: false });
    expect(effects).toEqual([]);
  });

  it('normal-reauthor T4 Loaded(fail) closes and says the file is missing', () => {
    const { state, effects } = step(loading(), { kind: 'Loaded', ok: false });
    expect(state).toEqual(initialReauthorState());
    expect(effects).toEqual([{ kind: 'release' }, { kind: 'notify', message: MISSING }]);
  });

  it('normal-reauthor T5 Close or Discard while loading only mark the load cancelled (Discard of a deleted picture says so)', () => {
    expect(step(loading(), { kind: 'Close' })).toEqual({ state: loading({ cancelled: true }), effects: [] });
    expect(step(loading(), { kind: 'Discard', reason: 'deleted' })).toEqual({ state: loading({ cancelled: true }), effects: [{ kind: 'notify', message: DELETED }] });
    expect(step(loading(), { kind: 'Discard', reason: 'unloaded' })).toEqual({ state: loading({ cancelled: true }), effects: [] });
  });

  it('normal-reauthor T6 a load that finishes after a cancel closes, releases, shows nothing and says nothing', () => {
    for (const event of [{ kind: 'Loaded', ok: true, params: A }, { kind: 'Loaded', ok: false }] as ReauthorEvent[]) {
      const { state, effects } = step(loading({ cancelled: true }), event);
      expect(state).toEqual(initialReauthorState());
      expect(effects).toEqual([{ kind: 'release' }]);
    }
  });

  it('normal-reauthor T7 every other event while loading changes nothing; Flush resolves at once', () => {
    const others: ReauthorEvent[] = [
      { kind: 'Open', allowed: true }, { kind: 'Drag', values: B }, { kind: 'Release', values: B }, { kind: 'Reset' }, { kind: 'JobDone', jobId: 1 },
      { kind: 'JobFailed', jobId: 1 }, { kind: 'SaveTimer' }, { kind: 'SaveDone', written: A }, { kind: 'SaveFailed' },
    ];
    for (const event of others) expect(step(loading(), event)).toEqual({ state: loading(), effects: [] });
    expect(step(loading(), { kind: 'Flush' })).toEqual({ state: loading(), effects: [{ kind: 'resolveFlush' }] });
  });
});

describe('reauthorReducer: sliders', () => {
  it('normal-reauthor T8 Drag sets the draft clamped and computes nothing; a field not given keeps its draft value', () => {
    const { state, effects } = step(open(), { kind: 'Drag', values: { slopeDeg: 99, seamRadius: 7.3 } });
    expect(state.draft).toEqual({ slopeDeg: 80, seamRadius: 7.5, seamFlatten: 100, sharpness: 0 });
    expect(effects).toEqual([]);
  });

  it('normal-reauthor T9 Release with no job running and new values starts job 1', () => {
    const { state, effects } = step(open(), { kind: 'Release', values: B });
    expect(state).toMatchObject({ running: 1, runningParams: B, draft: B, waiting: null });
    expect(effects).toEqual([{ kind: 'post', params: B, jobId: 1 }]);
  });

  it('normal-reauthor T10 Release while a job runs queues the values, and a later Release replaces the waiting ones', () => {
    const running = open({ running: 4, runningParams: B, nextJobId: 5 });
    const first = step(running, { kind: 'Release', values: C });
    expect(first.state.waiting).toEqual(C);
    expect(first.effects).toEqual([]);
    const second = step(first.state, { kind: 'Release', values: D });
    expect(second.state.waiting).toEqual(D);
    expect(second.state.running).toBe(4);
  });

  it('normal-reauthor T11 a Release equal to the running job clears the waiting values', () => {
    const state = open({ running: 4, runningParams: B, waiting: C, nextJobId: 5 });
    expect(step(state, { kind: 'Release', values: B }).state.waiting).toBeNull();
  });

  it('normal-reauthor T12 a Release equal to the applied values with nothing running does nothing', () => {
    const { state, effects } = step(open({ draft: B }), { kind: 'Release', values: A });
    expect(effects).toEqual([]);
    expect(state.running).toBeNull();
    expect(state.draft).toEqual(A);
  });

  it('normal-reauthor T13 Reset releases the saved values: a job when they differ from the applied ones, nothing when equal', () => {
    const differ = step(open({ applied: B, draft: B, saved: A }), { kind: 'Reset' });
    expect(differ.effects).toEqual([{ kind: 'post', params: A, jobId: 1 }]);
    expect(step(open(), { kind: 'Reset' }).effects).toEqual([]);
  });
});

describe('reauthorReducer: jobs', () => {
  const running = (over: Partial<ReauthorState> = {}): ReauthorState => open({ running: 2, runningParams: B, nextJobId: 3, ...over });

  it('normal-reauthor T14 a finished job applies its params, shows the pixels, marks the picture dirty and arms the timer', () => {
    const { state, effects } = step(running(), { kind: 'JobDone', jobId: 2 });
    expect(state).toMatchObject({ running: null, runningParams: null, applied: B, save: 'dirty' });
    expect(kinds(effects)).toEqual(['showPixels', 'arm']);
  });

  it('normal-reauthor T14 a finished job while a write runs makes the save writingDirty', () => {
    expect(step(running({ save: 'writing' }), { kind: 'JobDone', jobId: 2 }).state.save).toBe('writingDirty');
  });

  it('normal-reauthor T15 a finished job with waiting values shows its pixels and posts the waiting job at once', () => {
    const { state, effects } = step(running({ waiting: C }), { kind: 'JobDone', jobId: 2 });
    expect(state).toMatchObject({ running: 3, runningParams: C, waiting: null, applied: B, nextJobId: 4 });
    expect(effects).toEqual([{ kind: 'showPixels' }, { kind: 'post', params: C, jobId: 3 }, { kind: 'arm' }]);
  });

  it('normal-reauthor T16 the result of a job that is not the running one is dropped', () => {
    const before = running();
    expect(step(before, { kind: 'JobDone', jobId: 1 })).toEqual({ state: before, effects: [] });
    expect(step(open(), { kind: 'JobDone', jobId: 1 })).toEqual({ state: open(), effects: [] });
  });

  it('normal-reauthor T17 a failed job keeps the applied values, drops the waiting ones, resets the draft and says so', () => {
    const { state, effects } = step(running({ waiting: C, draft: C }), { kind: 'JobFailed', jobId: 2 });
    expect(state).toMatchObject({ running: null, runningParams: null, waiting: null, draft: A, applied: A });
    expect(effects).toEqual([{ kind: 'notify', message: NOT_UPDATED }]);
  });

  it('normal-reauthor T18 a failure of a job that is not the running one changes nothing', () => {
    const before = running();
    expect(step(before, { kind: 'JobFailed', jobId: 9 })).toEqual({ state: before, effects: [] });
  });
});

describe('reauthorReducer: saving', () => {
  it('normal-reauthor T19 the timer with a dirty picture starts a write of the applied values', () => {
    const { state, effects } = step(open({ applied: B, save: 'dirty' }), { kind: 'SaveTimer' });
    expect(state.save).toBe('writing');
    expect(effects).toEqual([{ kind: 'write', params: B }]);
  });

  it('normal-reauthor T20 the timer in every other case changes nothing', () => {
    for (const save of ['clean', 'writing', 'writingDirty'] as const) expect(step(open({ save }), { kind: 'SaveTimer' })).toEqual({ state: open({ save }), effects: [] });
    const closing = open({ save: 'dirty', closing: 'close', running: 1, runningParams: B, nextJobId: 2 });
    expect(step(closing, { kind: 'SaveTimer' })).toEqual({ state: closing, effects: [] });
  });

  it('normal-reauthor T21 a finished write makes the picture clean, records the saved values and clears the write error', () => {
    const { state, effects } = step(open({ save: 'writing', applied: B, writeError: true }), { kind: 'SaveDone', written: B });
    expect(state).toMatchObject({ save: 'clean', saved: B, writeError: false });
    expect(effects).toEqual([]);
  });

  it('normal-reauthor T22 a finished write while newer pixels wait leaves the picture dirty and arms the timer', () => {
    const { state, effects } = step(open({ save: 'writingDirty', applied: C }), { kind: 'SaveDone', written: B });
    expect(state).toMatchObject({ save: 'dirty', saved: B });
    expect(effects).toEqual([{ kind: 'arm' }]);
  });

  it('normal-reauthor T27 a failed write keeps the picture dirty, says so once, and does not re-arm', () => {
    const first = step(open({ save: 'writing' }), { kind: 'SaveFailed' });
    expect(first.state).toMatchObject({ save: 'dirty', writeError: true });
    expect(first.effects).toEqual([{ kind: 'notify', message: NOT_SAVED }]);
    const again = step({ ...first.state, save: 'writing' }, { kind: 'SaveFailed' });
    expect(again.effects).toEqual([]);
  });
});

describe('reauthorReducer: closing and flushing', () => {
  it('normal-reauthor T23 Close with nothing pending closes and releases', () => {
    expect(step(open(), { kind: 'Close' })).toEqual({ state: initialReauthorState(), effects: [{ kind: 'release' }] });
  });

  it('normal-reauthor T23 Close with an unsaved picture writes at once and cancels the timer; with a job running it waits', () => {
    const dirty = step(open({ applied: B, save: 'dirty' }), { kind: 'Close' });
    expect(dirty.state).toMatchObject({ closing: 'close', save: 'writing' });
    expect(dirty.effects).toEqual([{ kind: 'cancelTimer' }, { kind: 'write', params: B }]);
    const busy = step(open({ running: 1, runningParams: B, nextJobId: 2 }), { kind: 'Close' });
    expect(busy.state.closing).toBe('close');
    expect(busy.effects).toEqual([]);
  });

  it('normal-reauthor T23 a closing panel finishes its running and waiting jobs, then writes, then closes', () => {
    let state = step(open({ running: 1, runningParams: B, waiting: C, nextJobId: 2 }), { kind: 'Close' }).state;
    let result = step(state, { kind: 'JobDone', jobId: 1 });
    expect(result.effects).toEqual([{ kind: 'showPixels' }, { kind: 'post', params: C, jobId: 2 }]); // no timer while closing
    result = step(result.state, { kind: 'JobDone', jobId: 2 });
    expect(kinds(result.effects)).toEqual(['showPixels', 'cancelTimer', 'write']);
    state = result.state;
    expect(state.save).toBe('writing');
    result = step(state, { kind: 'SaveDone', written: C });
    expect(result).toEqual({ state: initialReauthorState(), effects: [{ kind: 'release' }] });
  });

  it('normal-reauthor T23 a job that finishes while an earlier write runs is written next, then the panel closes', () => {
    const state = open({ closing: 'close', running: 3, runningParams: B, nextJobId: 4, save: 'writing' });
    const afterJob = step(state, { kind: 'JobDone', jobId: 3 });
    expect(afterJob.state.save).toBe('writingDirty');
    const afterWrite = step(afterJob.state, { kind: 'SaveDone', written: A });
    expect(afterWrite.state.save).toBe('writing');
    expect(afterWrite.effects).toEqual([{ kind: 'cancelTimer' }, { kind: 'write', params: B }]);
    expect(step(afterWrite.state, { kind: 'SaveDone', written: B }).state.phase).toBe('closed');
  });

  it('normal-reauthor T24 Close during a flush turns it into a close', () => {
    const state = open({ closing: 'flush', running: 1, runningParams: B, nextJobId: 2 });
    expect(step(state, { kind: 'Close' }).state.closing).toBe('close');
  });

  it('normal-reauthor T25 Flush with nothing pending resolves at once; with an unsaved picture it writes and stays open', () => {
    expect(step(open(), { kind: 'Flush' })).toEqual({ state: open(), effects: [{ kind: 'resolveFlush' }] });
    const dirty = step(open({ applied: B, save: 'dirty' }), { kind: 'Flush' });
    expect(dirty.state).toMatchObject({ closing: 'flush', save: 'writing', phase: 'open' });
    expect(dirty.effects).toEqual([{ kind: 'cancelTimer' }, { kind: 'write', params: B }]);
    const done = step(dirty.state, { kind: 'SaveDone', written: B });
    expect(done.state).toMatchObject({ closing: 'none', save: 'clean', phase: 'open' });
    expect(done.effects).toEqual([{ kind: 'resolveFlush' }]);
  });

  it('normal-reauthor T26 while closing, Drag, Release, Reset and Flush change nothing', () => {
    for (const closing of ['close', 'flush'] as const) {
      const state = open({ closing, running: 1, runningParams: B, nextJobId: 2 });
      for (const event of [{ kind: 'Drag', values: C }, { kind: 'Release', values: C }, { kind: 'Reset' }, { kind: 'Flush' }] as ReauthorEvent[]) expect(step(state, event)).toEqual({ state, effects: [] });
    }
  });

  it('normal-reauthor T28 a failed write while closing closes anyway, says so (once), re-syncs the viewport and releases', () => {
    const state = open({ closing: 'close', save: 'writing', applied: B });
    expect(step(state, { kind: 'SaveFailed' })).toEqual({ state: initialReauthorState(), effects: [{ kind: 'notify', message: NOT_SAVED }, { kind: 'resync' }, { kind: 'release' }] });
    expect(step({ ...state, writeError: true }, { kind: 'SaveFailed' }).effects).toEqual([{ kind: 'resync' }, { kind: 'release' }]);
  });

  it('normal-reauthor T29 a failed write during a flush ends the flush, keeps the panel open and the picture dirty', () => {
    const state = open({ closing: 'flush', save: 'writing', applied: B });
    const { state: next, effects } = step(state, { kind: 'SaveFailed' });
    expect(next).toMatchObject({ phase: 'open', closing: 'none', save: 'dirty', writeError: true });
    expect(effects).toEqual([{ kind: 'notify', message: NOT_SAVED }, { kind: 'resolveFlush' }]);
  });
});

describe('reauthorReducer: discarding and the closed panel', () => {
  it('normal-reauthor T30 Discard closes at once without saving: timer cancelled, worker aborted, buffers released', () => {
    const state = open({ running: 1, runningParams: B, waiting: C, save: 'writing', nextJobId: 2 });
    expect(step(state, { kind: 'Discard', reason: 'deleted' })).toEqual({
      state: initialReauthorState(),
      effects: [{ kind: 'cancelTimer' }, { kind: 'abortWorker' }, { kind: 'release' }, { kind: 'notify', message: DELETED }],
    });
    expect(step(state, { kind: 'Discard', reason: 'unloaded' }).effects).toEqual([{ kind: 'cancelTimer' }, { kind: 'abortWorker' }, { kind: 'release' }]);
  });

  it('normal-reauthor T31 a closed panel ignores every event except Open, including the late result of a write that was in flight', () => {
    const events: ReauthorEvent[] = [
      { kind: 'Loaded', ok: true, params: A }, { kind: 'Drag', values: B }, { kind: 'Release', values: B }, { kind: 'Reset' }, { kind: 'JobDone', jobId: 1 }, { kind: 'JobFailed', jobId: 1 },
      { kind: 'SaveTimer' }, { kind: 'SaveDone', written: A }, { kind: 'SaveFailed' }, { kind: 'Close' }, { kind: 'Flush' }, { kind: 'Discard', reason: 'deleted' },
    ];
    for (const event of events) expect(step(initialReauthorState(), event)).toEqual({ state: initialReauthorState(), effects: event.kind === 'Flush' ? [{ kind: 'resolveFlush' }] : [] });
  });
});

describe('reauthorReducer: every reachable state', () => {
  const alphabet = (state: ReauthorState): ReauthorEvent[] => [
    { kind: 'Open', allowed: true }, { kind: 'Open', allowed: false },
    { kind: 'Loaded', ok: true, params: A }, { kind: 'Loaded', ok: false },
    { kind: 'Drag', values: B }, { kind: 'Release', values: A }, { kind: 'Release', values: B }, { kind: 'Release', values: C }, { kind: 'Reset' },
    { kind: 'JobDone', jobId: state.running ?? 999 }, { kind: 'JobDone', jobId: 999 }, { kind: 'JobFailed', jobId: state.running ?? 999 }, { kind: 'JobFailed', jobId: 999 },
    { kind: 'SaveTimer' }, { kind: 'SaveDone', written: state.applied }, { kind: 'SaveFailed' },
    { kind: 'Close' }, { kind: 'Flush' }, { kind: 'Discard', reason: 'deleted' }, { kind: 'Discard', reason: 'unloaded' },
  ];
  const keyOf = (state: ReauthorState): string => JSON.stringify({ ...state, nextJobId: 0, running: state.running !== null });

  it('normal-reauthor I5 no reachable state is illegal, and the reducer never throws or changes its input', () => {
    const seen = new Set<string>();
    const queue: ReauthorState[] = [initialReauthorState()];
    while (queue.length > 0 && seen.size < 20000) {
      const state = queue.shift()!;
      const key = keyOf(state);
      if (seen.has(key)) continue;
      seen.add(key);
      const frozen = JSON.stringify(state);
      expect(findIllegalReauthorState(state)).toBeNull();
      for (const event of alphabet(state)) {
        const result = step(state, event);
        expect(JSON.stringify(state)).toBe(frozen);
        expect(findIllegalReauthorState(result.state)).toBeNull();
        queue.push(result.state);
      }
    }
    expect(seen.size).toBeGreaterThan(50);
    expect(seen.size).toBeLessThan(20000); // the exploration closed: the state space is finite
  });

  it('normal-reauthor I7 from every reachable state, Close and finishing the outstanding work always ends closed with a release', () => {
    const seen = new Set<string>();
    const queue: ReauthorState[] = [initialReauthorState()];
    while (queue.length > 0 && seen.size < 20000) {
      const state = queue.shift()!;
      const key = keyOf(state);
      if (seen.has(key)) continue;
      seen.add(key);
      for (const event of alphabet(state)) queue.push(step(state, event).state);
      let current = state;
      let released = state.phase === 'closed';
      for (let turn = 0; turn < 20 && current.phase !== 'closed'; turn += 1) {
        let event: ReauthorEvent;
        if (current.phase === 'loading') event = current.cancelled ? { kind: 'Loaded', ok: true, params: A } : { kind: 'Close' };
        else if (current.closing === 'none') event = { kind: 'Close' };
        else if (current.running !== null) event = { kind: 'JobDone', jobId: current.running };
        else if (current.save === 'writing' || current.save === 'writingDirty') event = { kind: 'SaveDone', written: current.applied };
        else event = { kind: 'Close' };
        const result = step(current, event);
        if (result.effects.some((effect) => effect.kind === 'release')) released = true;
        current = result.state;
      }
      expect(current.phase).toBe('closed');
      expect(released).toBe(true);
    }
  });
});

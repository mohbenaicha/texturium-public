import { describe, expect, it } from 'vitest';
import { computeBakeSizePx, describeEnterAvailability, initialHostState, reduceHostState, type HostState } from '../../../src/app/host/hostState';
import type { RunError } from '../../../src/generation';
import type { BakeResult } from '../../../src/projection/engine';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';

const set = { id: 's1' } as SavedSetRecord;
const session = { dispose: () => undefined } as never;
const error: RunError = { category: 'storage-failed', retryable: true, message: 'The disk is full.' };
const bake = { sizePx: 4 } as BakeResult;

const open: HostState = { ...initialHostState, open: { set, session } };

describe('reduceHostState (mode R31, R32)', () => {
  it('R31 starts closed, idle and with no message', () => {
    expect(initialHostState).toEqual({ rows: [], open: null, busy: false, entering: false, enterError: null, leaveFailure: null, modeError: null });
  });

  it('viewport-layout R35 entering is on from the enter until it opens or fails, and not for a leave or a delete', () => {
    const entering = reduceHostState(initialHostState, { type: 'entering' });
    expect(entering.entering).toBe(true);
    expect(reduceHostState(entering, { type: 'entered', set, session }).entering).toBe(false);
    expect(reduceHostState(entering, { type: 'enter-failed', error }).entering).toBe(false);
    expect(reduceHostState(initialHostState, { type: 'leaving' }).entering).toBe(false);
    expect(reduceHostState(initialHostState, { type: 'deleting' }).entering).toBe(false);
  });

  it('R31 an enter marks busy and clears the last failed entry; a success opens the set', () => {
    const failed = reduceHostState(initialHostState, { type: 'enter-failed', error });
    const entering = reduceHostState(failed, { type: 'entering' });
    expect(entering).toMatchObject({ busy: true, enterError: null });
    expect(reduceHostState(entering, { type: 'entered', set, session })).toMatchObject({ busy: false, open: { set, session } });
  });

  it('R31 a failed entry keeps the mode closed and keeps the message for the list', () => {
    const state = reduceHostState(reduceHostState(initialHostState, { type: 'entering' }), { type: 'enter-failed', error });
    expect(state).toMatchObject({ busy: false, open: null, enterError: error });
  });

  it('R31 the rows are replaced as read', () => {
    const rows = [{ ok: true as const, set }];
    expect(reduceHostState(initialHostState, { type: 'rows-loaded', rows }).rows).toBe(rows);
  });

  it('R32 a failed leave keeps the set open and remembers what to retry', () => {
    const leaving = reduceHostState(open, { type: 'leaving' });
    expect(leaving.busy).toBe(true);
    const failed = reduceHostState(leaving, { type: 'leave-failed', kind: 'bake', bake, error });
    expect(failed).toMatchObject({ busy: false, open: { set, session }, leaveFailure: { kind: 'bake', bake, error } });
  });

  it('R32 a retry clears the message while it runs, and leaving closes the set for good', () => {
    const failed = reduceHostState(reduceHostState(open, { type: 'leaving' }), { type: 'leave-failed', kind: 'exit', error });
    expect(failed.leaveFailure).toEqual({ kind: 'exit', error });
    const retrying = reduceHostState(failed, { type: 'leaving' });
    expect(retrying.leaveFailure).toBeNull();
    expect(reduceHostState(retrying, { type: 'left' })).toMatchObject({ open: null, busy: false, leaveFailure: null });
  });

  it('R32 leaving without saving closes the set and drops the message', () => {
    const failed = reduceHostState(open, { type: 'leave-failed', kind: 'exit', error });
    expect(reduceHostState(failed, { type: 'left' })).toMatchObject({ open: null, leaveFailure: null });
  });

  it('R3 an engine error the mode reports is kept until the set is left or another is opened', () => {
    const reported = reduceHostState(open, { type: 'mode-error', message: 'The bake failed.' });
    expect(reported.modeError).toBe('The bake failed.');
    expect(reduceHostState(reported, { type: 'left' }).modeError).toBeNull();
    expect(reduceHostState(reported, { type: 'entered', set, session }).modeError).toBeNull();
  });

  it('R34 a reset forgets the open set, the message and the rows of the project that was left', () => {
    const failed = reduceHostState(open, { type: 'leave-failed', kind: 'exit', error });
    expect(reduceHostState({ ...failed, rows: [{ ok: true, set }] }, { type: 'reset' })).toEqual(initialHostState);
  });

  it('R32 the rows survive entering and leaving', () => {
    const rows = [{ ok: true as const, set }];
    const withRows = reduceHostState(initialHostState, { type: 'rows-loaded', rows });
    expect(reduceHostState(reduceHostState(withRows, { type: 'entered', set, session }), { type: 'left' }).rows).toBe(rows);
  });
});

describe('describeEnterAvailability (mode R33)', () => {
  it('R33 Enter is on when the project is writable and nothing runs', () => {
    expect(describeEnterAvailability({ canWrite: true, busy: false })).toBeNull();
  });

  it('R33 read-only names the other tab, and wins over a running task', () => {
    expect(describeEnterAvailability({ canWrite: false, busy: true })).toBe('This project is open in another tab.');
  });

  it('R33 a running Generate, Generate UV, Enter or leave asks to wait', () => {
    expect(describeEnterAvailability({ canWrite: true, busy: true })).toBe('Wait for the current task to finish.');
  });
});

describe('computeBakeSizePx (mode R32)', () => {
  it('R32 the bake is the atlas size when the renderer can hold it', () => {
    expect(computeBakeSizePx(2048, 16384)).toBe(2048);
  });

  it('R32 the bake is kept within the renderer\'s largest texture', () => {
    expect(computeBakeSizePx(4096, 2048)).toBe(2048);
  });
});

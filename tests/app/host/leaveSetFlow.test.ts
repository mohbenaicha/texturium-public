import { describe, expect, it, vi } from 'vitest';
import { runDiscardSet, runLeaveSet, runSwitchAway, type LeaveContext } from '../../../src/app/host/leaveSetFlow';
import type { BakeResult } from '../../../src/projection/engine';
import { storeFailure } from '../../../src/projects/storeError';
import { sampleNewSet } from '../../projects/store/storeFixtures';

const OK = { ok: true as const, value: undefined };
const SET = { ...sampleNewSet('set-1'), schemaVersion: 1, projectId: 'p1' };
const BAKE: BakeResult = { pixels: new Uint8ClampedArray(16), sizePx: 2, fillStats: {} as BakeResult['fillStats'] };
const PNG = new Blob(['png']);

function harness(patch: { flush?: () => Promise<unknown>; noteEdited?: () => unknown; saveBake?: () => Promise<unknown>; encodePng?: () => Promise<Blob> } = {}) {
  const order: string[] = [];
  const session = { dispose: vi.fn(() => void order.push('dispose')), getSnapshot: vi.fn() };
  const autosave = {
    noteEdited: vi.fn(patch.noteEdited ?? (() => (order.push('note'), OK))),
    flush: vi.fn(patch.flush ?? (async () => (order.push('flush'), OK))),
    dispose: vi.fn(() => void order.push('autosave-dispose')),
  };
  const deps = {
    store: { saveBake: vi.fn(patch.saveBake ?? (async () => (order.push('saveBake'), { ok: true as const, value: {} }))) },
    encodePng: vi.fn(patch.encodePng ?? (async () => (order.push('encode'), PNG))),
  };
  const context = { set: SET, session, autosave, bake: BAKE } as unknown as LeaveContext;
  return { order, session, autosave, deps, context };
}

describe('runLeaveSet exit (mode R32)', () => {
  it('R32 saves the engine state, flushes, then disposes the session, in that order', async () => {
    const h = harness();
    expect(await runLeaveSet('exit', h.context, h.deps as never)).toEqual({ ok: true });
    expect(h.order).toEqual(['note', 'flush', 'dispose', 'autosave-dispose']);
    expect(h.autosave.noteEdited).toHaveBeenCalledWith('set-1', h.session);
  });

  it('R32 a failed flush returns the error and leaves the session and the saver alive', async () => {
    const h = harness({ flush: async () => storeFailure('quota-exceeded', 'The disk is full.') });
    expect(await runLeaveSet('exit', h.context, h.deps as never)).toMatchObject({ ok: false, error: { category: 'storage-failed', retryable: true, message: 'The disk is full.' } });
    expect(h.session.dispose).not.toHaveBeenCalled();
    expect(h.autosave.dispose).not.toHaveBeenCalled();
  });

  it('R32 a retry after the store works again saves and leaves', async () => {
    let failing = true;
    const h = harness({ flush: async () => (failing ? storeFailure('quota-exceeded', 'The disk is full.') : OK) });
    expect(await runLeaveSet('exit', h.context, h.deps as never)).toMatchObject({ ok: false });
    failing = false;
    expect(await runLeaveSet('exit', h.context, h.deps as never)).toEqual({ ok: true });
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
  });

  it('R32 an engine state that cannot be read (disposed session) is an engine error and nothing is disposed or flushed', async () => {
    const h = harness({ noteEdited: () => ({ ok: false, error: { code: 'aborted', message: 'The projection session was disposed.' } }) });
    expect(await runLeaveSet('exit', h.context, h.deps as never)).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(h.autosave.flush).not.toHaveBeenCalled();
  });

  it('R32 does not touch the bake in an exit', async () => {
    const h = harness();
    await runLeaveSet('exit', h.context, h.deps as never);
    expect(h.deps.encodePng).not.toHaveBeenCalled();
    expect(h.deps.store.saveBake).not.toHaveBeenCalled();
  });
});

describe('runLeaveSet bake (mode R32)', () => {
  it('R32 saves, encodes the toolbar\'s bake, stores it at its size, then disposes; it never bakes again', async () => {
    const h = harness();
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toEqual({ ok: true });
    expect(h.order).toEqual(['note', 'flush', 'encode', 'saveBake', 'dispose', 'autosave-dispose']);
    expect(h.deps.encodePng).toHaveBeenCalledWith(BAKE);
    expect(h.deps.store.saveBake).toHaveBeenCalledWith('set-1', PNG, 2);
    expect((h.session as { bake?: unknown }).bake).toBeUndefined();
  });

  it('R32 a failed encode leaves the session open', async () => {
    const h = harness({ encodePng: async () => { throw new Error('canvas lost'); } });
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toMatchObject({ ok: false, error: { category: 'engine', message: 'The baked texture could not be encoded.', details: 'canvas lost' } });
    expect(h.session.dispose).not.toHaveBeenCalled();
  });

  it('R32 a failed saveBake leaves the session open', async () => {
    const h = harness({ saveBake: async () => storeFailure('storage-unavailable', 'No storage.') });
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'No storage.' } });
    expect(h.session.dispose).not.toHaveBeenCalled();
  });

  it('R32 a bake with no result is refused', async () => {
    const h = harness();
    const withoutBake: LeaveContext = { set: h.context.set, session: h.context.session, autosave: h.context.autosave };
    expect(await runLeaveSet('bake', withoutBake, h.deps as never)).toMatchObject({ ok: false, error: { category: 'engine' } });
    expect(h.session.dispose).not.toHaveBeenCalled();
  });
});

describe('runDiscardSet and runSwitchAway (mode R32, R34)', () => {
  it('R32 leaving without saving disposes the session and the saver and writes nothing', () => {
    const h = harness();
    runDiscardSet(h.context);
    expect(h.order).toEqual(['dispose', 'autosave-dispose']);
    expect(h.autosave.flush).not.toHaveBeenCalled();
  });

  it('R34 switching away reads the state and disposes the session before any awaited write', async () => {
    let release: (value: unknown) => void = () => undefined;
    const h = harness({ flush: () => new Promise((resolve) => { release = resolve; }) });
    const done = runSwitchAway(h.context, vi.fn());
    expect(h.order).toEqual(['note', 'dispose']); // synchronous: the engine slot is free at once
    expect(h.autosave.dispose).not.toHaveBeenCalled(); // the saver stays until its flush has settled
    release(OK);
    await done;
    expect(h.autosave.dispose).toHaveBeenCalledTimes(1);
  });

  it('R34 a failed flush after the switch calls reportFull, and the saver is still disposed afterwards', async () => {
    const reportFull = vi.fn();
    const h = harness({ flush: async () => storeFailure('quota-exceeded', 'The disk is full.') });
    await runSwitchAway(h.context, reportFull);
    expect(reportFull).toHaveBeenCalledTimes(1);
    expect(h.autosave.dispose).toHaveBeenCalledTimes(1);
  });

  it('R34 a session that cannot export (already disposed) is still disposed and the flush still runs', async () => {
    const h = harness({ noteEdited: () => ({ ok: false, error: { code: 'aborted', message: 'disposed' } }) });
    await runSwitchAway(h.context, vi.fn());
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(h.autosave.flush).toHaveBeenCalledTimes(1);
  });
});

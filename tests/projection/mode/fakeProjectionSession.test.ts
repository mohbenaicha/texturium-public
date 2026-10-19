import { describe, expect, it, vi } from 'vitest';
import { createFakeProjectionSession } from './fakeProjectionSession';

describe('fakeProjectionSession (the test double)', () => {
  it('R5 it records every call in order with its arguments', () => {
    const session = createFakeProjectionSession();
    session.beginStroke();
    session.stamp({ point: [0, 0, 0], radiusWorld: 1, hardness: 0.5, strength: 0.6, op: 'add' });
    session.endStroke();
    expect(session.calls.map((call) => call.name)).toEqual(['beginStroke', 'stamp', 'endStroke']);
    expect(session.callsTo('stamp')[0]?.args[0]).toMatchObject({ radiusWorld: 1 });
  });

  it('R27 setLayerActive changes the snapshot and announces it, as the real session does', () => {
    const session = createFakeProjectionSession();
    const heard = vi.fn();
    session.on('state-changed', heard);
    session.setLayerActive(3, true);
    expect(session.getSnapshot().activeLayers).toEqual([false, false, false, true, false, false]);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('R5 a change to the value a field already has announces nothing and keeps the snapshot object, as the real session does', () => {
    const session = createFakeProjectionSession({ activeLayers: [false, true, false, false, false, false] });
    const heard = vi.fn();
    session.on('state-changed', heard);
    const before = session.getSnapshot();
    session.setLayerActive(1, true);
    session.setDebugProjection(false);
    session.setSnapshot({ canUndo: false, layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] } });
    expect(heard).not.toHaveBeenCalled();
    expect(session.getSnapshot()).toBe(before);
  });

  it('R5 the snapshot is read-only, so a component that changes it by mistake fails in tests as it would in the app', () => {
    const session = createFakeProjectionSession();
    const snapshot = session.getSnapshot();
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(() => (snapshot.activeLayers as boolean[]).push(true)).toThrow();
    expect(() => (snapshot.layerValues.v as number[]).push(1)).toThrow();
  });

  it('R28 while the session waits for a rebuild, edits and view changes fail with context-lost and change nothing', () => {
    const session = createFakeProjectionSession({ phase: 'rebuilding' });
    const results = [session.setLayerActive(0, true), session.beginStroke(), session.setDebugProjection(true), session.layerCoverageMaterial(0)];
    for (const result of results) expect(result.ok ? 'ok' : result.error.code).toBe('context-lost');
    expect(session.getSnapshot().activeLayers[0]).toBe(false);
    expect(session.getSnapshot().debugOn).toBe(false);
  });

  it('R28 a disposed session answers aborted', () => {
    const session = createFakeProjectionSession({ phase: 'disposed' });
    const result = session.setLayerActive(0, true);
    expect(result.ok ? 'ok' : result.error.code).toBe('aborted');
  });

  it('R27 a layer that does not exist is refused and nothing changes', () => {
    const session = createFakeProjectionSession();
    for (const layer of [-1, 6, 1.5, Number.NaN]) {
      const result = session.setLayerActive(layer, true);
      expect(result.ok ? 'ok' : result.error.code).toBe('internal');
    }
    expect(session.getSnapshot().activeLayers.some(Boolean)).toBe(false);
    expect(session.resetLayer(6).ok).toBe(false);
  });

  it('R5 the snapshot is the same object until something changes', () => {
    const session = createFakeProjectionSession();
    expect(session.getSnapshot()).toBe(session.getSnapshot());
    const before = session.getSnapshot();
    session.setSnapshot({ canUndo: true });
    expect(session.getSnapshot()).not.toBe(before);
    expect(session.getSnapshot().canUndo).toBe(true);
  });

  it('R26 the debug view swaps the display material and unsubscribing stops the events', () => {
    const session = createFakeProjectionSession();
    const heard = vi.fn();
    const stop = session.on('state-changed', heard);
    expect(session.displayMaterial).toBe(session.normalMaterial);
    session.setDebugProjection(true);
    expect(session.displayMaterial).toBe(session.debugMaterial);
    stop();
    session.setDebugProjection(false);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(session.listenerCount('state-changed')).toBe(0);
  });

  it('R16 layerCoverageMaterial gives the same material for the same layer and another for another layer', () => {
    const session = createFakeProjectionSession();
    const first = session.layerCoverageMaterial(2);
    const again = session.layerCoverageMaterial(2);
    const other = session.layerCoverageMaterial(3);
    expect(first.ok && again.ok && other.ok).toBe(true);
    if (first.ok && again.ok && other.ok) {
      expect(first.value).toBe(again.value);
      expect(first.value).not.toBe(other.value);
    }
  });

  it('R28 failNext makes the next call to that method fail once', () => {
    const session = createFakeProjectionSession();
    session.failNext('beginStroke', { code: 'context-lost', message: 'lost' });
    expect(session.beginStroke().ok).toBe(false);
    expect(session.beginStroke().ok).toBe(true);
  });

  it('R29 a bake stays pending until finishBake, and failNext makes it fail at once', async () => {
    const session = createFakeProjectionSession();
    let finished = false;
    const pending = session.bake({ sizePx: 1024 }).then((result) => {
      finished = true;
      return result;
    });
    await Promise.resolve();
    expect(finished).toBe(false);
    session.finishBake({ ok: false, error: { code: 'aborted', message: 'stopped' } });
    expect((await pending).ok).toBe(false);
    session.failNext('bake', { code: 'out-of-memory', message: 'no memory' });
    expect((await session.bake({ sizePx: 1024 })).ok).toBe(false);
  });

  it('R29 emit sends progress and error events to their listeners only', () => {
    const session = createFakeProjectionSession();
    const progress = vi.fn();
    const error = vi.fn();
    session.on('progress', progress);
    session.on('error', error);
    session.emit('progress', { phase: 'bake', fraction: 0.5 });
    expect(progress).toHaveBeenCalledWith({ phase: 'bake', fraction: 0.5 });
    expect(error).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { createSessionEvents } from '../../../../src/projection/engine/session/sessionEvents';
import type { SessionSnapshot } from '../../../../src/projection/engine/session/sessionTypes';

const initial: SessionSnapshot = {
  kind: 'albedo',
  maxActiveLayers: 6,
  underlay: false,
  maskOpacity: 1,
  maxAngleDeg: 90,
  activeLayers: [false, false, false, false, false, false],
  enabledLayers: [true, true, true, true, true, true],
  layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] },
  canUndo: false,
  canRedo: false,
  debugOn: false,
  existingOn: false,
  existingAvailable: false,
  memoryMiB: 0,
  phase: 'loading',
};

// A frame scheduler the test steps by hand.
function createManualFrames(): { schedule: (callback: () => void) => void; runFrame: () => void; pending: () => number } {
  let callbacks: (() => void)[] = [];
  return {
    schedule: (callback) => callbacks.push(callback),
    runFrame: () => {
      const now = callbacks;
      callbacks = [];
      now.forEach((callback) => callback());
    },
    pending: () => callbacks.length,
  };
}

describe('session snapshot (A8)', () => {
  it('contract the snapshot is the same object until a value changes', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    const first = events.getSnapshot();
    expect(events.update({ phase: 'loading', canUndo: false })).toBe(false);
    expect(events.getSnapshot()).toBe(first);
    expect(events.update({ phase: 'ready' })).toBe(true);
    expect(events.getSnapshot()).not.toBe(first);
    expect(events.getSnapshot().phase).toBe('ready');
  });

  it('contract equal array values do not count as a change, different ones do', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    const first = events.getSnapshot();
    expect(events.update({ layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }, activeLayers: [false, false, false, false, false, false] })).toBe(false);
    expect(events.getSnapshot()).toBe(first);
    expect(events.update({ activeLayers: [true, false, false, false, false, false] })).toBe(true);
    expect(events.getSnapshot().activeLayers[0]).toBe(true);
  });

  it('engine R57 a change of the existing view switch or of its availability alone is published, an equal one is not', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    expect(events.update({ existingOn: false, existingAvailable: false })).toBe(false);
    expect(events.update({ existingAvailable: true })).toBe(true);
    expect(events.getSnapshot().existingAvailable).toBe(true);
    expect(events.update({ existingOn: true })).toBe(true);
    expect(events.getSnapshot().existingOn).toBe(true);
    expect(events.update({ existingOn: false })).toBe(true);
    expect(events.getSnapshot().existingOn).toBe(false);
  });

  it('mask-mode R9 a new mask opacity or underlay is a change, an equal one is not', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    expect(events.update({ maskOpacity: 1, underlay: false })).toBe(false);
    expect(events.update({ maskOpacity: 0.5 })).toBe(true);
    expect(events.getSnapshot().maskOpacity).toBe(0.5);
    expect(events.update({ underlay: true })).toBe(true);
  });

  it('engine R55 a new max angle is a change, an equal one is not', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    expect(events.update({ maxAngleDeg: 90 })).toBe(false);
    expect(events.update({ maxAngleDeg: 60 })).toBe(true);
    expect(events.getSnapshot().maxAngleDeg).toBe(60);
  });

  it('contract the snapshot is immutable: it is frozen and later changes to the arrays passed in do not reach it', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    const values = { v: [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] };
    events.update({ layerValues: values });
    values.v[0] = 0.9;
    const snapshot = events.getSnapshot();
    expect(snapshot.layerValues.v[0]).toBe(0.1);
    expect(Object.isFrozen(snapshot)).toBe(true);
    expect(Object.isFrozen(snapshot.layerValues)).toBe(true);
    expect(Object.isFrozen(snapshot.layerValues.v)).toBe(true);
    expect(Object.isFrozen(snapshot.activeLayers)).toBe(true);
  });
});

describe('session events (A8)', () => {
  it('contract state-changed is delivered at most once per animation frame, with the latest snapshot', () => {
    const frames = createManualFrames();
    const events = createSessionEvents(initial, frames.schedule);
    const listener = vi.fn();
    events.on('state-changed', listener);
    events.update({ phase: 'ready' });
    events.update({ canUndo: true });
    events.update({ memoryMiB: 41.5 });
    expect(listener).not.toHaveBeenCalled();
    expect(frames.pending()).toBe(1);
    frames.runFrame();
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener.mock.calls[0]![0]).toBe(events.getSnapshot());
    expect(listener.mock.calls[0]![0]).toMatchObject({ phase: 'ready', canUndo: true, memoryMiB: 41.5 });
    events.update({ canUndo: false });
    frames.runFrame();
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('contract an update that changes nothing schedules no frame and sends nothing', () => {
    const frames = createManualFrames();
    const events = createSessionEvents(initial, frames.schedule);
    const listener = vi.fn();
    events.on('state-changed', listener);
    events.update({ phase: 'loading' });
    expect(frames.pending()).toBe(0);
    frames.runFrame();
    expect(listener).not.toHaveBeenCalled();
  });

  it('contract unsubscribe stops delivery, also for a frame that is already scheduled', () => {
    const frames = createManualFrames();
    const events = createSessionEvents(initial, frames.schedule);
    const listener = vi.fn();
    const unsubscribe = events.on('state-changed', listener);
    events.update({ phase: 'ready' });
    unsubscribe();
    frames.runFrame();
    expect(listener).not.toHaveBeenCalled();
    unsubscribe(); // twice is harmless
  });

  it('contract progress and error are delivered at once, to their own listeners only', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    const onProgress = vi.fn();
    const onError = vi.fn();
    const onState = vi.fn();
    events.on('progress', onProgress);
    events.on('error', onError);
    events.on('state-changed', onState);
    events.emitProgress({ phase: 'Baking', fraction: 0.5 });
    events.emitError({ code: 'context-lost', message: 'The graphics context was lost.' });
    expect(onProgress).toHaveBeenCalledWith({ phase: 'Baking', fraction: 0.5 });
    expect(onError).toHaveBeenCalledWith({ code: 'context-lost', message: 'The graphics context was lost.' });
    expect(onState).not.toHaveBeenCalled();
  });

  it('contract a listener that throws does not stop the other listeners', () => {
    const events = createSessionEvents(initial, createManualFrames().schedule);
    const after = vi.fn();
    events.on('progress', () => {
      throw new Error('listener bug');
    });
    events.on('progress', after);
    expect(() => events.emitProgress({ phase: 'x', fraction: 1 })).not.toThrow();
    expect(after).toHaveBeenCalledTimes(1);
  });

  it('contract after close nothing is delivered and updates are ignored', () => {
    const frames = createManualFrames();
    const events = createSessionEvents(initial, frames.schedule);
    const listener = vi.fn();
    events.on('state-changed', listener);
    events.update({ phase: 'ready' });
    events.close();
    frames.runFrame();
    expect(listener).not.toHaveBeenCalled();
    expect(events.update({ phase: 'baking' })).toBe(false);
    expect(events.on('state-changed', listener)).toBeTypeOf('function');
  });
});

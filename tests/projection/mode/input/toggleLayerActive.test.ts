import { describe, expect, it } from 'vitest';
import { toggleLayerActive } from '../../../../src/projection/mode/input/toggleLayerActive';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createFakeProjectionSession } from '../fakeProjectionSession';

describe('toggleLayerActive', () => {
  it('R19 flips the store flag and pushes the new value to the session', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    expect(toggleLayerActive(store, session, 2).ok).toBe(true);
    expect(store.getState().activeLayers[2]).toBe(true);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[2, true]]);
    toggleLayerActive(store, session, 2);
    expect(store.getState().activeLayers[2]).toBe(false);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([
      [2, true],
      [2, false],
    ]);
  });

  it('R19 a layer that does not exist changes nothing and calls nothing', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    expect(toggleLayerActive(store, session, 6).ok).toBe(false);
    expect(toggleLayerActive(store, session, -1).ok).toBe(false);
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
  });

  it('custom R22 a layer without an image is refused by the session, so a key or a badge changes neither side', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession({ enabledLayers: [true, true, false, true, true, true] });
    expect(toggleLayerActive(store, session, 2).ok).toBe(false);
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    expect(session.getSnapshot().activeLayers[2]).toBe(false);
    expect(toggleLayerActive(store, session, 3).ok).toBe(true);
    expect(store.getState().activeLayers[3]).toBe(true);
  });

  it('R19 when the engine refuses, the failure comes back and the store keeps the flag it had', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession({ phase: 'rebuilding' });
    expect(toggleLayerActive(store, session, 0).ok).toBe(false);
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    store.getState().setActiveLayers([true, false, false, false, false, false]);
    expect(toggleLayerActive(store, session, 0).ok).toBe(false);
    expect(store.getState().activeLayers[0]).toBe(true);
  });
});

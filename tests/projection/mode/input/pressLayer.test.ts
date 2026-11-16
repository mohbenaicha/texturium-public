import { describe, expect, it } from 'vitest';
import { pressLayer } from '../../../../src/projection/mode/input/pressLayer';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createFakeProjectionSession } from '../fakeProjectionSession';

describe('pressLayer', () => {
  it('R17 toggles the layer in the session and the store and asks for one flash of it, in one call', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    expect(pressLayer(store, session, 4).ok).toBe(true);
    expect(store.getState().activeLayers[4]).toBe(true);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[4, true]]);
    expect(store.getState().flashRequest).toEqual({ layer: 4, id: 1 });
  });

  it('R17 pressing again switches the layer off and flashes again with a new request', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    pressLayer(store, session, 1);
    pressLayer(store, session, 1);
    expect(store.getState().activeLayers[1]).toBe(false);
    expect(store.getState().flashRequest).toEqual({ layer: 1, id: 2 });
  });

  it('R17 a refused change (the engine is rebuilding) leaves the store alone and asks for no flash', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession({ phase: 'rebuilding' });
    expect(pressLayer(store, session, 2).ok).toBe(false);
    expect(store.getState().activeLayers[2]).toBe(false);
    expect(store.getState().flashRequest).toBeNull();
  });

  it('R17 a layer that does not exist changes nothing and flashes nothing', () => {
    const store = createModeStore();
    expect(pressLayer(store, createFakeProjectionSession(), 9).ok).toBe(false);
    expect(store.getState().flashRequest).toBeNull();
  });
});

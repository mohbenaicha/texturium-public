import { describe, expect, it } from 'vitest';
import { applyEntryLayers } from '../../../../src/projection/mode/input/applyEntryLayers';
import type { Direction } from '../../../../src/projection/mode/input/pickClosestLayer';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createFakeProjectionSession } from '../fakeProjectionSession';

const CORE: Direction[] = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];

describe('applyEntryLayers', () => {
  it('R27 entering with the orbit camera nearest Back activates only Back and tells the session all six flags', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    const result = applyEntryLayers({ store, session, orbitViewDirection: { x: 0.1, y: 0, z: 1 }, viewDirections: CORE });
    expect(result.ok).toBe(true);
    expect(store.getState().activeLayers).toEqual([false, false, true, false, false, false]);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([
      [0, false],
      [1, false],
      [2, true],
      [3, false],
      [4, false],
      [5, false],
    ]);
    expect(session.getSnapshot().activeLayers).toEqual([false, false, true, false, false, false]);
  });

  it('R27 a tie between two layers activates the lower number', () => {
    const store = createModeStore();
    applyEntryLayers({ store, session: createFakeProjectionSession(), orbitViewDirection: { x: -1, y: 0, z: -1 }, viewDirections: CORE });
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
  });

  it('custom R22 the closest layer that has an image is activated, and the session is never asked about a layer without one', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession({ enabledLayers: [true, true, false, true, true, true] });
    const result = applyEntryLayers({ store, session, orbitViewDirection: { x: 0.1, y: 0, z: 1 }, viewDirections: CORE, enabledLayers: [true, true, false, true, true, true] });
    expect(result.ok).toBe(true);
    expect(store.getState().activeLayers.filter(Boolean)).toHaveLength(1);
    expect(store.getState().activeLayers[2]).toBe(false);
    expect(session.callsTo('setLayerActive').map((call) => call.args[0])).toEqual([0, 1, 3, 4, 5]);
  });

  it('custom R22 a set with no layer that has an image activates nothing', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    const none = [false, false, false, false, false, false];
    expect(applyEntryLayers({ store, session, orbitViewDirection: { x: 0, y: 0, z: 1 }, viewDirections: CORE, enabledLayers: none }).ok).toBe(true);
    expect(store.getState().activeLayers).toEqual(none);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
  });

  it('R27 entering a set again replaces the flags left from the last visit', () => {
    const store = createModeStore();
    store.getState().setActiveLayers([true, true, true, true, true, true]);
    const session = createFakeProjectionSession();
    applyEntryLayers({ store, session, orbitViewDirection: { x: 0, y: 1, z: 0 }, viewDirections: CORE });
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, true]);
  });

  it('R27 the step is one-shot: it adds no listener, and later session events make no further call and keep the flags', () => {
    // The live orbit (the viewport reporting a new camera direction) is wired in M8; here the step itself must hold nothing that could follow it.
    const store = createModeStore();
    const session = createFakeProjectionSession();
    applyEntryLayers({ store, session, orbitViewDirection: { x: 0, y: 0, z: -1 }, viewDirections: CORE });
    expect(session.listenerCount('state-changed')).toBe(0);
    expect(session.listenerCount('progress')).toBe(0);
    expect(session.listenerCount('error')).toBe(0);
    const before = session.callsTo('setLayerActive').length;
    session.setSnapshot({ memoryMiB: 12 });
    session.emit('progress', { phase: 'Loading', fraction: 0.5 });
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
    expect(session.callsTo('setLayerActive')).toHaveLength(before);
  });

  it('R27 the first engine failure is returned and the store still holds the chosen flags', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession({ phase: 'rebuilding' });
    const result = applyEntryLayers({ store, session, orbitViewDirection: { x: 0, y: 0, z: -1 }, viewDirections: CORE });
    expect(result.ok).toBe(false);
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
  });

  it('R27 without six camera directions nothing is activated', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    const result = applyEntryLayers({ store, session, orbitViewDirection: { x: 0, y: 0, z: -1 }, viewDirections: [] });
    expect(result.ok).toBe(true);
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toHaveLength(6);
  });
});

describe('applyEntryLayers for a mask set (mask-mode R2)', () => {
  it('mask-mode R2 the entry records the set kind and activates only the nearest layer', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    const result = applyEntryLayers({ store, session, kind: 'mask', orbitViewDirection: { x: 0.1, y: 0, z: 1 }, viewDirections: CORE });
    expect(result.ok).toBe(true);
    expect(store.getState().kind).toBe('mask');
    expect(store.getState().activeLayers).toEqual([false, false, true, false, false, false]);
  });
});

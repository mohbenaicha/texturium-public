import { ShaderMaterial } from 'three';
import type { BakeResult, EngineError, Result, SessionEventMap, SessionSnapshot } from '../../../src/projection/engine';
import type { ModeSession } from '../../../src/projection/mode/modeSession';
import { createSessionEvents } from '../../../src/projection/engine/session/sessionEvents';
import { LAYER_COUNT } from '../../../src/projection/mode/modeStore';

export interface FakeCall {
  name: string;
  args: unknown[];
}

export interface FakeProjectionSession extends ModeSession {
  readonly calls: FakeCall[];
  callsTo(name: string): FakeCall[];
  setSnapshot(patch: Partial<SessionSnapshot>): void; // a new snapshot object, announced as state-changed
  emit<K extends keyof SessionEventMap>(event: K, payload: SessionEventMap[K]): void;
  failNext(name: string, error: EngineError): void; // the next call to that method fails with this error
  finishBake(result: Result<BakeResult>): void; // a bake stays pending until this is called
  listenerCount(event: keyof SessionEventMap): number;
  readonly normalMaterial: ShaderMaterial;
  readonly debugMaterial: ShaderMaterial;
  readonly bitmaps: FakeBitmap[]; // every preview bitmap handed out, with whether the caller closed it
}

export interface FakeBitmap {
  layer: number;
  width: number;
  height: number;
  closed: boolean;
  close(): void;
}

const OK: Result<void> = { ok: true, value: undefined };

export function createFakeSnapshot(patch: Partial<SessionSnapshot> = {}): SessionSnapshot {
  return {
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
    existingOn: false, // engine R57: the existing view switch
    existingAvailable: true, // engine R57: a start image or labels are resident
    memoryMiB: 0,
    phase: 'ready',
    ...patch,
  };
}

const failed = (code: EngineError['code'], message: string): { ok: false; error: EngineError } => ({ ok: false, error: { code, message } });

// Like the real session's snapshots: read-only, so code that changes one in place fails in tests as it would in the app.
function freezeSnapshot(snapshot: SessionSnapshot): SessionSnapshot {
  return Object.freeze({
    ...snapshot,
    activeLayers: Object.freeze([...snapshot.activeLayers]) as boolean[],
    layerValues: Object.freeze({ v: Object.freeze([...snapshot.layerValues.v]) as number[] }),
  });
}

// Stands in for ProjectionSession in mode tests: records every call, returns a snapshot the test controls, emits the same events and
// needs no WebGL. As in the real session, setting a layer active or turning the debug view on changes the snapshot, a change to the
// value a field already has does nothing, and edits fail while the session waits for a rebuild or is disposed or the layer does not
// exist. Not modelled: `state-changed` goes out at once here, not once per animation frame.
export function createFakeProjectionSession(initial: Partial<SessionSnapshot> = {}): FakeProjectionSession {
  const calls: FakeCall[] = [];
  const failures = new Map<string, EngineError>();
  const listeners: { [K in keyof SessionEventMap]: Set<(payload: SessionEventMap[K]) => void> } = {
    'state-changed': new Set(),
    progress: new Set(),
    error: new Set(),
  };
  const normalMaterial = new ShaderMaterial();
  const debugMaterial = new ShaderMaterial();
  const coverage = new Map<number, ShaderMaterial>();
  let snapshot = freezeSnapshot(createFakeSnapshot(initial));
  let bakeDone: ((result: Result<BakeResult>) => void) | null = null;
  let revision = 0; // like the real session: every call that can change a weight raises it, active flags and the debug view do not
  const bitmaps: FakeBitmap[] = [];

  const emit = <K extends keyof SessionEventMap>(event: K, payload: SessionEventMap[K]): void => {
    for (const listener of [...listeners[event]]) listener(payload);
  };
  // The real session's own change detection (a field it ignored once hid the Existing switch's changes from the toolbar), with the frame step skipped.
  const detector = createSessionEvents(snapshot, (callback) => callback());
  const change = (patch: Partial<SessionSnapshot>): void => {
    if (!detector.update(patch)) return;
    snapshot = detector.getSnapshot();
    emit('state-changed', snapshot);
  };
  // What the real session checks before it acts: not disposed, not waiting for a rebuild, and the layer (when given) is 0 to 5.
  const refusal = (layer?: number): { ok: false; error: EngineError } | undefined => {
    if (snapshot.phase === 'disposed') return failed('aborted', 'The projection session was disposed.');
    if (snapshot.phase === 'rebuilding') return failed('context-lost', 'The graphics context was lost; the session is waiting for rebuild().');
    if (layer !== undefined && !(Number.isInteger(layer) && layer >= 0 && layer < LAYER_COUNT)) return failed('internal', `Layer ${layer} does not exist.`);
    if (layer !== undefined && snapshot.enabledLayers[layer] === false) return failed('internal', `Layer ${layer} has no image in this set and cannot be changed.`);
    return undefined;
  };
  // Records the call, then answers with the session's refusal, or the failure queued for it, if any.
  const record = (name: string, args: unknown[], layer?: number): Result<void> => {
    calls.push({ name, args });
    const refused = refusal(layer);
    if (refused) return refused;
    const error = failures.get(name);
    if (!error) return OK;
    failures.delete(name);
    return { ok: false, error };
  };

  return {
    calls,
    callsTo: (name) => calls.filter((call) => call.name === name),
    normalMaterial,
    debugMaterial,
    get displayMaterial() {
      return snapshot.debugOn ? debugMaterial : normalMaterial;
    },
    getSnapshot: () => snapshot,
    on: (event, listener) => {
      const set = listeners[event] as Set<typeof listener>;
      set.add(listener);
      return () => set.delete(listener);
    },
    setSnapshot: change,
    emit,
    failNext: (name, error) => void failures.set(name, error),
    finishBake: (result) => {
      change({ phase: 'ready' });
      bakeDone?.(result);
    },
    listenerCount: (event) => listeners[event].size,
    setLayerActive(layer, active) {
      const result = record('setLayerActive', [layer, active], layer);
      // As the real session: where one layer may be active, switching one on switches the others off.
      if (result.ok) change({ activeLayers: snapshot.activeLayers.map((value, i) => (i === layer ? active : active && snapshot.maxActiveLayers === 1 ? false : value)) });
      return result;
    },
    setMaskOpacity(value) {
      const result = record('setMaskOpacity', [value]);
      if (result.ok && snapshot.underlay) change({ maskOpacity: Math.min(1, Math.max(0, value)) });
      return result;
    },
    // As the real session: a value outside 10..90 is clamped, a non-finite one is ignored, and the same angle changes nothing.
    setMaxAngle(degrees) {
      const result = record('setMaxAngle', [degrees]);
      if (result.ok && Number.isFinite(degrees)) change({ maxAngleDeg: Math.min(90, Math.max(10, degrees)) });
      return result;
    },
    bitmaps,
    get weightRevision() {
      return revision;
    },
    layerWeightPreview(layer, sizePx) {
      const result = record('layerWeightPreview', [layer, sizePx], layer);
      if (!result.ok) return Promise.resolve(result);
      const bitmap: FakeBitmap = { layer, width: sizePx, height: sizePx, closed: false, close: () => void (bitmap.closed = true) };
      bitmaps.push(bitmap);
      return Promise.resolve({ ok: true, value: bitmap as unknown as ImageBitmap });
    },
    beginStroke: () => record('beginStroke', []),
    endStroke: () => record('endStroke', []),
    stamp(stamp) {
      revision += 1;
      return record('stamp', [stamp]);
    },
    applyLayerDrag(drag) {
      revision += 1;
      return record('applyLayerDrag', [drag]);
    },
    undo() {
      revision += 1;
      return record('undo', []);
    },
    redo() {
      revision += 1;
      return record('redo', []);
    },
    resetLayer(layer) {
      revision += 1;
      return record('resetLayer', [layer], layer);
    },
    resetAll() {
      revision += 1;
      return record('resetAll', []);
    },
    layerCoverageMaterial(layer) {
      const result = record('layerCoverageMaterial', [layer], layer);
      if (!result.ok) return result;
      if (!coverage.has(layer)) coverage.set(layer, new ShaderMaterial());
      return { ok: true, value: coverage.get(layer) as ShaderMaterial };
    },
    setDebugProjection(on) {
      const result = record('setDebugProjection', [on]);
      if (result.ok) change(on ? { debugOn: true, existingOn: false } : { debugOn: false }); // engine R57: the two views never show together
      return result;
    },
    setExistingView(on) {
      const result = record('setExistingView', [on]);
      if (result.ok && !snapshot.debugOn) change({ existingOn: on });
      return result;
    },
    bake(options) {
      calls.push({ name: 'bake', args: [options] });
      const refused = refusal();
      if (refused) return Promise.resolve(refused);
      const error = failures.get('bake');
      if (error) {
        failures.delete('bake');
        return Promise.resolve({ ok: false, error });
      }
      change({ phase: 'baking' }); // like the real session: baking from the call until the result
      return new Promise((resolve) => {
        bakeDone = resolve;
      });
    },
  };
}

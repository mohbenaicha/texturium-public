import type { EngineError } from '../errors';
import type { ProgressUpdate } from '../hooks';
import type { SessionEventMap, SessionEventName, SessionSnapshot } from './sessionTypes';

type FrameScheduler =(callback: () => void) => void;

export interface SessionEvents {
  getSnapshot(): SessionSnapshot;
  update(patch: Partial<SessionSnapshot>): boolean; // true when a value changed
  emitProgress(update: ProgressUpdate): void;
  emitError(error: EngineError): void;
  on<K extends SessionEventName>(event: K, listener: (payload: SessionEventMap[K]) => void): () => void;
  close(): void;
}

const scheduleOnNextFrame: FrameScheduler = (callback) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => callback());
  else setTimeout(callback, 16);
};

const sameArray = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((value, i) => value === b[i]);

function freezeSnapshot(snapshot: SessionSnapshot): SessionSnapshot {
  return Object.freeze({
    ...snapshot,
    activeLayers: Object.freeze([...snapshot.activeLayers]) as boolean[],
    layerValues: Object.freeze({ v: Object.freeze([...snapshot.layerValues.v]) as number[] }),
  });
}

function isChanged(current: SessionSnapshot, patch: Partial<SessionSnapshot>): boolean {
  return (
    (patch.activeLayers !== undefined && !sameArray(patch.activeLayers, current.activeLayers)) ||
    (patch.layerValues !== undefined && !sameArray(patch.layerValues.v, current.layerValues.v)) ||
    (patch.canUndo !== undefined && patch.canUndo !== current.canUndo) ||
    (patch.canRedo !== undefined && patch.canRedo !== current.canRedo) ||
    (patch.debugOn !== undefined && patch.debugOn !== current.debugOn) ||
    (patch.maskOpacity !== undefined && patch.maskOpacity !== current.maskOpacity) ||
    (patch.maxAngleDeg !== undefined && patch.maxAngleDeg !== current.maxAngleDeg) ||
    (patch.underlay !== undefined && patch.underlay !== current.underlay) ||
    (patch.memoryMiB !== undefined && patch.memoryMiB !== current.memoryMiB) ||
    (patch.phase !== undefined && patch.phase !== current.phase)
  );
}

// The session's cached snapshot and its listeners. `state-changed` goes out at most once per animation frame with the latest
// snapshot; `progress` and `error` go out at once. A listener that throws does not stop the others.
export function createSessionEvents(initial: SessionSnapshot, scheduleFrame: FrameScheduler = scheduleOnNextFrame): SessionEvents {
  let snapshot = freezeSnapshot(initial);
  let closed = false;
  let framePending = false;
  const listeners: { [K in SessionEventName]: Set<(payload: SessionEventMap[K]) => void> } = {
    'state-changed': new Set(),
    progress: new Set(),
    error: new Set(),
  };

  function deliver<K extends SessionEventName>(event: K, payload: SessionEventMap[K]): void {
    for (const listener of [...listeners[event]]) {
      try {
        listener(payload);
      } catch {
        // A faulty listener must not break the session or the other listeners.
      }
    }
  }

  return {
    getSnapshot: () => snapshot,
    update(patch) {
      if (closed || !isChanged(snapshot, patch)) return false;
      snapshot = freezeSnapshot({ ...snapshot, ...patch });
      if (!framePending) {
        framePending = true;
        scheduleFrame(() => {
          framePending = false;
          if (!closed) deliver('state-changed', snapshot);
        });
      }
      return true;
    },
    emitProgress(update) {
      if (!closed) deliver('progress', update);
    },
    emitError(error) {
      if (!closed) deliver('error', error);
    },
    on(event, listener) {
      if (closed) return () => undefined;
      const set = listeners[event] as Set<typeof listener>;
      set.add(listener);
      return () => {
        set.delete(listener);
      };
    },
    close() {
      closed = true;
      for (const set of Object.values(listeners)) set.clear();
    },
  };
}

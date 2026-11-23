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

// Every field the patch names is compared (a hand-kept list once left out the existing view switch, so its changes never reached the toolbar).
function isChanged(current: SessionSnapshot, patch: Partial<SessionSnapshot>): boolean {
  return (Object.keys(patch) as (keyof SessionSnapshot)[]).some((key) => {
    const next = patch[key];
    if (next === undefined) return false;
    if (key === 'layerValues') return !sameArray((next as SessionSnapshot['layerValues']).v, current.layerValues.v);
    if (Array.isArray(next)) return !sameArray(next, current[key] as unknown as readonly unknown[]);
    return next !== current[key];
  });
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

export const SAVE_IDLE_MS = 2000;

export interface IdleSaver {
  /** Something changed: saves once, `SAVE_IDLE_MS` after the last call. */
  schedule(): void;
  /** Saves now when something is pending (a flush point: close, export, Download model, projection open); true when nothing is left unsaved. */
  flush(): Promise<boolean>;
  /** Mask-bake-session R11: a flush point that saves even with nothing pending, and tells the save so (`atFlush`). It runs in the same one-at-a-time loop as the idle save, so the two never overlap. */
  flushAll(): Promise<boolean>;
  /** Drops what is pending; later calls do nothing. */
  dispose(): void;
}

/**
 * Mask-mode R14: the idle-debounced save of the owned pictures. At most one save runs at a time; an edit that arrives during one is saved by the next. A save that
 * answers false leaves the edit pending, so the next pause or flush retries it.
 */
export function createIdleSaver(save: (atFlush: boolean) => Promise<boolean>, idleMs: number = SAVE_IDLE_MS): IdleSaver {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending = false;
  let atFlush = false; // the next save is a flush point's
  let running: Promise<boolean> | null = null;
  let disposed = false;

  const clearTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };

  const drain = (): Promise<boolean> => {
    if (running !== null) return running;
    running = (async () => {
      let saved = true;
      while (pending && !disposed) {
        pending = false;
        const mode = atFlush;
        atFlush = false;
        saved = await save(mode);
        if (!saved) {
          pending = true; // the edit is still not stored
          break;
        }
      }
      running = null;
      return saved;
    })();
    return running;
  };

  return {
    schedule() {
      if (disposed) return;
      pending = true;
      clearTimer();
      timer = setTimeout(() => void drain(), idleMs);
    },
    async flush() {
      if (disposed) return true;
      clearTimer();
      if (running !== null) await running; // the save in flight finishes first; a change that came during it is then saved
      if (!pending) return true;
      return drain();
    },
    async flushAll() {
      if (disposed) return true;
      clearTimer();
      if (running !== null) await running;
      atFlush = true;
      pending = true;
      return drain();
    },
    dispose() {
      disposed = true;
      pending = false;
      clearTimer();
    },
  };
}

/** normal-reauthor R13: a write 2 seconds after the last finished job. */
export const SAVE_DELAY_MS = 2000;

export interface ReauthorSaveScheduler {
  /** Starts the wait again from now. */
  arm(): void;
  /** Stops a pending call; nothing pending is fine. */
  cancel(): void;
}

/** Owns the save timer of the normal panel: one timer at most, so Close and Discard can promise that none is left (R14, I7). */
export function createSaveScheduler(onDue: () => void): ReauthorSaveScheduler {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  return {
    arm() {
      cancel();
      timer = setTimeout(() => {
        timer = null;
        onDue();
      }, SAVE_DELAY_MS);
    },
    cancel,
  };
}

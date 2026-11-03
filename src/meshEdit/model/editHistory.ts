export interface HistoryEntry {
  bytes: number; // what the entry keeps alive, for the byte cap
  undo(): void;
  redo(): void;
}

interface HistoryLimits {
  maxSteps: number;
  maxBytes: number;
}

export interface EditHistory {
  push(entry: HistoryEntry): void;
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  bytes(): number;
  clear(): void;
}

const DEFAULT_LIMITS: HistoryLimits = { maxSteps: 30, maxBytes: 256 * 1024 * 1024 };

/** R23: undo and redo of edits, the last 30 steps within 256 MB. The newest step is always kept, even if it alone is over the cap. */
export function createEditHistory(limits: HistoryLimits = DEFAULT_LIMITS): EditHistory {
  let done: HistoryEntry[] = [];
  let undone: HistoryEntry[] = [];
  const totalBytes = (): number => done.reduce((sum, e) => sum + e.bytes, 0) + undone.reduce((sum, e) => sum + e.bytes, 0);

  return {
    push(entry) {
      undone = [];
      done.push(entry);
      while (done.length > limits.maxSteps || (done.length > 1 && totalBytes() > limits.maxBytes)) done.shift();
    },
    undo() {
      const entry = done.pop();
      if (!entry) return false;
      entry.undo();
      undone.push(entry);
      return true;
    },
    redo() {
      const entry = undone.pop();
      if (!entry) return false;
      entry.redo();
      done.push(entry);
      return true;
    },
    canUndo: () => done.length > 0,
    canRedo: () => undone.length > 0,
    bytes: totalBytes,
    clear() {
      done = [];
      undone = [];
    },
  };
}

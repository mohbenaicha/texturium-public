// Optional cancellation and progress for long engine operations (specs/projection/engine/contracts.md).
export interface ProgressUpdate {
  phase: string;
  fraction: number;
}

export interface ProgressHooks {
  signal?: AbortSignal;
  onProgress?: (update: ProgressUpdate) => void;
}

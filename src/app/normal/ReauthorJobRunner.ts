import type { LegacyReauthorRequest, ReauthorJobRequest, ReauthorJobResponse } from '../../generation/normal/reauthor/handleReauthorJob';
import type { PixelPicture } from '../../generation/normal/uprightTypes';

export interface ReauthorWorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: { message: string }) => void) | null;
  onmessageerror: ((event: unknown) => void) | null;
  postMessage: (message: ReauthorJobRequest) => void;
  terminate: () => void;
}

export type ReauthorJobOutcome = { kind: 'done'; jobId: number; pixels: PixelPicture } | { kind: 'failed'; jobId: number };

export interface ReauthorJobRunner {
  /** Starts one job on a fresh worker; a job still running is ended first (at most one job). */
  post(request: LegacyReauthorRequest): void;
  /** Ends the worker; nothing is reported for the job that was running. */
  abort(): void;
}

/**
 * Owns the worker of the normal panel (normal-reauthor R11): one fresh worker per job, ended after its answer, so a late answer can never arrive (as `runNormalWork` does).
 * The outcome is reported once per job and never after `abort`; a worker that cannot be created or posted to is a failed job, reported on a microtask so the caller is not re-entered.
 */
export function createReauthorJobRunner(createWorker: () => ReauthorWorkerLike, onOutcome: (outcome: ReauthorJobOutcome) => void): ReauthorJobRunner {
  let current: ReauthorWorkerLike | null = null;

  const end = (): void => {
    const worker = current;
    current = null;
    worker?.terminate();
  };

  return {
    post(request) {
      end();
      let worker: ReauthorWorkerLike;
      try {
        worker = createWorker();
      } catch {
        queueMicrotask(() => onOutcome({ kind: 'failed', jobId: request.jobId }));
        return;
      }
      current = worker;
      const finish = (outcome: ReauthorJobOutcome): void => {
        if (current !== worker) return; // aborted or replaced: its answer is dropped (I6)
        end();
        onOutcome(outcome);
      };
      worker.onmessage = (event) => {
        const response = event.data as ReauthorJobResponse;
        finish(response.kind === 'reauthor' ? { kind: 'done', jobId: response.jobId, pixels: response.pixels } : { kind: 'failed', jobId: request.jobId });
      };
      worker.onerror = () => finish({ kind: 'failed', jobId: request.jobId });
      worker.onmessageerror = () => finish({ kind: 'failed', jobId: request.jobId });
      try {
        worker.postMessage(request);
      } catch {
        queueMicrotask(() => finish({ kind: 'failed', jobId: request.jobId }));
      }
    },
    abort: end,
  };
}

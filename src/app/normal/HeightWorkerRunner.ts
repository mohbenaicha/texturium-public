import type { ReauthorJobResponse } from '../../generation/normal/reauthor/handleReauthorJob';
import type { PixelPicture, UvMesh } from '../../generation/normal/uprightTypes';
import type { ReauthorParams } from '../../normalRecipe/reauthorParams';
import type { ReauthorJobOutcome, ReauthorWorkerLike } from './ReauthorJobRunner';

export interface HeightWorkerRunner {
  /** Starts the worker and loads the height picture into it; true when it answers loaded, false on any failure (worker not made, crash, failed load, abort). */
  load(loadId: number, baseHeight: PixelPicture, mesh: UvMesh): Promise<boolean>;
  /** One release on the loaded worker. The reducer posts one at a time; an answer for another job id is ignored. */
  post(jobId: number, loadId: number, params: ReauthorParams): void;
  /** Ends the worker, which frees everything it holds (normal-height-edit R15, R16); nothing is reported afterwards. */
  abort(): void;
}

/**
 * The worker of a height picture's panel (normal-height-edit R15): ONE worker for the panel's life, so the load is paid once and every slider release reuses it.
 * Unlike `createReauthorJobRunner` it is never ended after an answer; a failure or `abort` ends it, and a release after that fails at once (reported on a microtask).
 */
export function createHeightWorkerRunner(createWorker: () => ReauthorWorkerLike, onOutcome: (outcome: ReauthorJobOutcome) => void): HeightWorkerRunner {
  let current: ReauthorWorkerLike | null = null;
  let settleLoad: ((loaded: boolean) => void) | null = null;
  let waitingJob: number | null = null;

  const end = (): void => {
    const worker = current;
    current = null;
    waitingJob = null;
    worker?.terminate();
    const pending = settleLoad;
    settleLoad = null;
    pending?.(false);
  };

  const fail = (worker: ReauthorWorkerLike): void => {
    if (current !== worker) return;
    const job = waitingJob;
    const wasLoading = settleLoad !== null;
    end(); // settles a pending load as false
    if (job !== null && !wasLoading) onOutcome({ kind: 'failed', jobId: job });
  };

  const handle = (worker: ReauthorWorkerLike, response: ReauthorJobResponse): void => {
    if (current !== worker) return; // aborted or replaced: its answer is dropped (I6)
    if (response.kind === 'loaded') {
      const pending = settleLoad;
      settleLoad = null;
      pending?.(true);
    } else if (response.kind === 'reauthor') {
      if (response.jobId !== waitingJob) return;
      waitingJob = null;
      onOutcome({ kind: 'done', jobId: response.jobId, pixels: response.pixels });
    } else if (response.kind === 'failed') {
      fail(worker);
    }
  };

  return {
    load(loadId, baseHeight, mesh) {
      end();
      let worker: ReauthorWorkerLike;
      try {
        worker = createWorker();
      } catch {
        return Promise.resolve(false);
      }
      current = worker;
      const loaded = new Promise<boolean>((resolve) => {
        settleLoad = resolve;
      });
      worker.onmessage = (event) => handle(worker, event.data as ReauthorJobResponse);
      worker.onerror = () => fail(worker);
      worker.onmessageerror = () => fail(worker);
      try {
        worker.postMessage({ kind: 'load', jobId: 0, loadId, baseHeight, mesh });
      } catch {
        fail(worker);
      }
      return loaded;
    },
    post(jobId, loadId, params) {
      const worker = current;
      if (worker === null) {
        queueMicrotask(() => onOutcome({ kind: 'failed', jobId }));
        return;
      }
      waitingJob = jobId;
      try {
        worker.postMessage({ kind: 'release', jobId, loadId, params });
      } catch {
        fail(worker);
      }
    },
    abort: end,
  };
}

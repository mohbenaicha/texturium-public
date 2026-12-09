import type { SetImages } from '../projection/engine';
import type { UpscaleReply, UpscaleRequest } from './upscaleProtocol';

/** The part of a Worker the job uses; tests give a fake. */
export interface UpscaleWorkerLike {
  onmessage: ((event: { data: UpscaleReply }) => void) | null;
  onerror: ((event: { message?: string }) => void) | null;
  onmessageerror: (() => void) | null;
  postMessage(request: UpscaleRequest, transfer: Transferable[]): void;
  terminate(): void;
}

/** `image` counts from 1; `fraction` is of that image. */
export interface UpscaleProgress {
  image: number;
  count: number;
  fraction: number;
}

export type UpscaleOutcome = { ok: true; images: SetImages } | { ok: false; reason: 'aborted' } | { ok: false; reason: 'failed'; message: string };

export interface UpscaleDeps {
  signal?: AbortSignal;
  onProgress?: (progress: UpscaleProgress) => void;
  createWorker?: () => UpscaleWorkerLike;
}

type Upscaled = Extract<UpscaleReply, { type: 'done' }>;

const createUpscaleWorker = (): UpscaleWorkerLike => new Worker(new URL('./upscaleWorker.ts', import.meta.url), { type: 'module' }) as unknown as UpscaleWorkerLike;

const STOPPED = 'The upscaling stopped unexpectedly.';

// Rejects when the worker itself breaks. Listened for from the worker's start, so a failure between two images is not lost.
function watchWorker(worker: UpscaleWorkerLike): Promise<never> {
  const broken = new Promise<never>((_resolve, reject) => {
    worker.onerror = (event) => reject(new Error(event.message || STOPPED));
    worker.onmessageerror = () => reject(new Error(STOPPED));
  });
  broken.catch(() => undefined); // heard by upscaleOne; a worker that breaks after the last image matters to nobody
  return broken;
}

// Sends one image and waits for its answer; a failure of the work or of the worker, and Cancel, reject.
function upscaleOne(worker: UpscaleWorkerLike, broken: Promise<never>, request: UpscaleRequest, signal: AbortSignal | undefined, onFraction: (fraction: number) => void): Promise<Upscaled> {
  return new Promise((resolve, reject) => {
    const finish = (settle: () => void): void => {
      signal?.removeEventListener('abort', onAbort);
      worker.onmessage = null;
      settle();
    };
    const onAbort = (): void => finish(() => reject(new Error(STOPPED)));
    signal?.addEventListener('abort', onAbort);
    broken.catch((error: unknown) => finish(() => reject(error as Error)));
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') onFraction(data.fraction);
      else if (data.type === 'done') finish(() => resolve(data));
      else finish(() => reject(new Error(data.message)));
    };
    worker.postMessage(request, [request.bitmap]);
  });
}

// The upscaled images behind the interface the engine reads a set through; each is decoded when asked for and owned by the asker.
function createUpscaledImages(upscaled: Upscaled[]): SetImages {
  return {
    sizes: upscaled.map(({ width, height }) => ({ width, height })),
    open: async (index) => ({ ok: true, value: await createImageBitmap(upscaled[index]!.blob) }),
  };
}

/**
 * Upscale R6-R9: a decorator over a set's images. Every image goes through one worker, one at a time, and is kept as a compressed PNG; the worker is
 * ended when the work finishes, fails or is cancelled, which gives back the memory of the model. Never rejects.
 */
export async function upscaleSetImages(images: SetImages, { signal, onProgress, createWorker = createUpscaleWorker }: UpscaleDeps = {}): Promise<UpscaleOutcome> {
  const aborted: UpscaleOutcome = { ok: false, reason: 'aborted' };
  let worker: UpscaleWorkerLike | undefined;
  try {
    worker = createWorker();
    const broken = watchWorker(worker);
    const count = images.sizes.length;
    const upscaled: Upscaled[] = [];
    for (let index = 0; index < count; index += 1) {
      if (signal?.aborted) return aborted;
      const opened = await images.open(index);
      if (!opened.ok) return { ok: false, reason: 'failed', message: opened.error.message };
      if (signal?.aborted) {
        opened.value.close();
        return aborted;
      }
      upscaled.push(await upscaleOne(worker, broken, {type: 'image', index, bitmap: opened.value }, signal, (fraction) => onProgress?.({ image: index + 1, count, fraction })));
    }
    return { ok: true, images: createUpscaledImages(upscaled) };
  } catch (error) {
    if (signal?.aborted) return aborted;
    return { ok: false, reason: 'failed', message: error instanceof Error ? error.message : String(error) };
  } finally {
    worker?.terminate();
  }
}

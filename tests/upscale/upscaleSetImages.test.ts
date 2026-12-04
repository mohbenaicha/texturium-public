import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SetImages } from '../../src/projection/engine';
import type { UpscaleReply, UpscaleRequest } from '../../src/upscale/upscaleProtocol';
import { upscaleSetImages, type UpscaleWorkerLike } from '../../src/upscale/upscaleSetImages';

const sizes = [{ width: 10, height: 20 }, { width: 30, height: 40 }];

function createImages(open: SetImages['open'] = async (index) => ({ ok: true, value: { index } as unknown as ImageBitmap })): SetImages {
  return { sizes, open };
}

function createWorker(answer: (request: UpscaleRequest) => UpscaleReply[] = (request) => [
  { type: 'progress', index: request.index, fraction: 1 },
  { type: 'done', index: request.index, blob: new Blob([`${request.index}`]), width: sizes[request.index]!.width * 2, height: sizes[request.index]!.height * 2 },
]) {
  const worker: UpscaleWorkerLike & { posted: number[] } = {
    posted: [],
    onmessage: null,
    onerror: null,
    onmessageerror: null,
    terminate: vi.fn<() => void>(),
    postMessage(request) {
      worker.posted.push(request.index);
      queueMicrotask(() => answer(request).forEach((reply) => worker.onmessage?.({ data: reply })));
    },
  };
  return worker;
}

describe('upscaleSetImages (upscale R6-R9)', () => {
  beforeEach(() => vi.stubGlobal('createImageBitmap', vi.fn(async (blob: Blob) => ({ text: await blob.text() }))));
  afterEach(() => vi.unstubAllGlobals());

  it('TestR6_the_result_reads_like_the_set_at_twice_the_size', async () => {
    const worker = createWorker();
    const progress = vi.fn();
    const outcome = await upscaleSetImages(createImages(), { createWorker: () => worker, onProgress: progress });
    if (!outcome.ok) throw new Error('failed');
    expect(outcome.images.sizes).toEqual([{ width: 20, height: 40 }, { width: 60, height: 80 }]);
    await expect(outcome.images.open(1)).resolves.toEqual({ ok: true, value: { text: '1' } });
    expect(progress.mock.calls.at(-1)![0]).toEqual({ image: 2, count: 2, fraction: 1 });
  });

  it('TestR7_one_image_at_a_time_and_the_worker_ends', async () => {
    const worker = createWorker();
    const open = vi.fn(async () => ({ ok: true as const, value: {} as ImageBitmap }));
    await upscaleSetImages(createImages(open), { createWorker: () => worker });
    expect(worker.posted).toEqual([0, 1]);
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('TestR8_cancel_ends_the_worker_and_asks_for_no_more_images', async () => {
    const controller = new AbortController();
    const worker = createWorker(() => []);
    const pending = upscaleSetImages(createImages(), { createWorker: () => worker, signal: controller.signal });
    await Promise.resolve();
    controller.abort();
    await expect(pending).resolves.toEqual({ ok: false, reason: 'aborted' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('TestR9_a_worker_failure_is_reported_and_the_worker_ends', async () => {
    const worker = createWorker(() => [{ type: 'failed', message: 'out of memory' }]);
    await expect(upscaleSetImages(createImages(), { createWorker: () => worker })).resolves.toEqual({ ok: false, reason: 'failed', message: 'out of memory' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('TestR9_a_worker_that_dies_before_an_image_is_sent_is_a_failure', async () => {
    const worker = createWorker(() => []); // a dead worker answers nothing
    const open: SetImages['open'] = async () => {
      worker.onerror?.({ message: 'the worker file could not be loaded' });
      return { ok: true, value: {} as ImageBitmap };
    };
    const outcome = await Promise.race([
      upscaleSetImages(createImages(open), { createWorker: () => worker }),
      new Promise((resolve) => setTimeout(() => resolve('hangs'), 50)),
    ]);
    expect(outcome).toEqual({ ok: false, reason: 'failed', message: 'the worker file could not be loaded' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('TestR9_a_reply_that_cannot_be_read_is_a_failure', async () => {
    const worker = createWorker(() => []);
    const pending = upscaleSetImages(createImages(), { createWorker: () => worker });
    await new Promise((resolve) => setTimeout(resolve, 0));
    worker.onmessageerror!();
    await expect(pending).resolves.toMatchObject({ ok: false, reason: 'failed' });
  });

  it('TestR9_a_worker_that_breaks_or_cannot_start_is_a_failure', async () => {
    const worker = createWorker(() => []);
    const pending = upscaleSetImages(createImages(), { createWorker: () => worker });
    await new Promise((resolve) => setTimeout(resolve, 0));
    worker.onerror!({ message: 'boom' });
    await expect(pending).resolves.toEqual({ ok: false, reason: 'failed', message: 'boom' });
    await expect(upscaleSetImages(createImages(), { createWorker: () => { throw new Error('no workers'); } })).resolves.toEqual({ ok: false, reason: 'failed', message: 'no workers' });
  });

  it('TestR9_an_image_that_cannot_be_read_is_a_failure', async () => {
    const worker = createWorker();
    const open = vi.fn(async () => ({ ok: false as const, error: { code: 'image-unreadable' as const, message: 'unreadable' } }));
    await expect(upscaleSetImages(createImages(open), { createWorker: () => worker })).resolves.toEqual({ ok: false, reason: 'failed', message: 'unreadable' });
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});

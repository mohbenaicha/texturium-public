import { describe, expect, it } from 'vitest';
import { createHeightWorkerRunner } from '../../../src/app/normal/HeightWorkerRunner';
import type { ReauthorJobOutcome, ReauthorWorkerLike } from '../../../src/app/normal/ReauthorJobRunner';
import type { ReauthorJobRequest } from '../../../src/generation/normal/reauthor/handleReauthorJob';
import { DEFAULT_PARAMS } from '../../../src/normalRecipe/reauthorParams';
import { MESH } from './sessionFixtures';

class FakeHeightWorker implements ReauthorWorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  onmessageerror: ((event: unknown) => void) | null = null;
  requests: ReauthorJobRequest[] = [];
  terminated = false;
  postMessage(message: ReauthorJobRequest): void {
    this.requests.push(message);
  }
  terminate(): void {
    this.terminated = true;
  }
  say(data: unknown): void {
    this.onmessage?.({ data });
  }
}

const picture = { side: 2, rgba: new Uint8ClampedArray(16) };
function setup() {
  const workers: FakeHeightWorker[] = [];
  const outcomes: ReauthorJobOutcome[] = [];
  const runner = createHeightWorkerRunner(() => {
    const worker = new FakeHeightWorker();
    workers.push(worker);
    return worker;
  }, (outcome) => outcomes.push(outcome));
  return { runner, workers, outcomes };
}

describe('HeightWorkerRunner', () => {
  it('normal-height-edit R15 one worker serves the load and every release; the load resolves true on loaded', async () => {
    const { runner, workers, outcomes } = setup();
    const loading = runner.load(4, picture, MESH);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.requests[0]).toMatchObject({ kind: 'load', loadId: 4 });
    workers[0]!.say({ kind: 'loaded', jobId: 0, loadId: 4 });
    expect(await loading).toBe(true);
    runner.post(1, 4, DEFAULT_PARAMS);
    workers[0]!.say({ kind: 'reauthor', jobId: 1, pixels: picture });
    runner.post(2, 4, DEFAULT_PARAMS);
    workers[0]!.say({ kind: 'reauthor', jobId: 2, pixels: picture });
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(false);
    expect(outcomes.map((outcome) => [outcome.kind, outcome.jobId])).toEqual([['done', 1], ['done', 2]]);
    expect(workers[0]!.requests.slice(1)).toMatchObject([{ kind: 'release', jobId: 1, loadId: 4 }, { kind: 'release', jobId: 2, loadId: 4 }]);
  });

  it('normal-height-edit R15 a failed load, a crash while loading and a worker that cannot be made all resolve false', async () => {
    const failed = setup();
    const one = failed.runner.load(1, picture, MESH);
    failed.workers[0]!.say({ kind: 'failed', jobId: 0, message: 'no' });
    expect(await one).toBe(false);
    expect(failed.workers[0]!.terminated).toBe(true);
    const crashed = setup();
    const two = crashed.runner.load(1, picture, MESH);
    crashed.workers[0]!.onerror?.({ message: 'x' });
    expect(await two).toBe(false);
    const none = createHeightWorkerRunner(() => { throw new Error('no workers'); }, () => undefined);
    expect(await none.load(1, picture, MESH)).toBe(false);
  });

  it('normal-height-edit R15 a failed release is reported as a failed job and the worker is ended; later releases fail at once', async () => {
    const { runner, workers, outcomes } = setup();
    const loading = runner.load(1, picture, MESH);
    workers[0]!.say({ kind: 'loaded', jobId: 0, loadId: 1 });
    await loading;
    runner.post(5, 1, DEFAULT_PARAMS);
    workers[0]!.say({ kind: 'failed', jobId: 5, message: 'boom' });
    expect(outcomes).toEqual([{ kind: 'failed', jobId: 5 }]);
    runner.post(6, 1, DEFAULT_PARAMS);
    await Promise.resolve();
    expect(outcomes[1]).toEqual({ kind: 'failed', jobId: 6 });
  });

  it('normal-height-edit R15 abort ends the worker, resolves a pending load false, and drops a late answer', async () => {
    const { runner, workers, outcomes } = setup();
    const loading = runner.load(1, picture, MESH);
    runner.abort();
    expect(await loading).toBe(false);
    expect(workers[0]!.terminated).toBe(true);
    workers[0]!.say({ kind: 'loaded', jobId: 0, loadId: 1 });
    expect(outcomes).toEqual([]);
  });

  it('normal-height-edit R15 an answer for a job that is not the posted one is ignored', async () => {
    const { runner, workers, outcomes } = setup();
    const loading = runner.load(1, picture, MESH);
    workers[0]!.say({ kind: 'loaded', jobId: 0, loadId: 1 });
    await loading;
    runner.post(3, 1, DEFAULT_PARAMS);
    workers[0]!.say({ kind: 'reauthor', jobId: 2, pixels: picture });
    expect(outcomes).toEqual([]);
    workers[0]!.say({ kind: 'reauthor', jobId: 3, pixels: picture });
    expect(outcomes).toHaveLength(1);
  });
});

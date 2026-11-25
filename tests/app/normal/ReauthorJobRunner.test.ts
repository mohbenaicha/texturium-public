import { describe, expect, it } from 'vitest';
import { createReauthorJobRunner, type ReauthorJobOutcome } from '../../../src/app/normal/ReauthorJobRunner';
import { DEFAULT_PARAMS } from '../../../src/normalRecipe/reauthorParams';
import { FakeWorker, MESH, pixelsFor } from './sessionFixtures';

const request = (jobId: number) => ({ kind: 'reauthor' as const, jobId, base: pixelsFor(DEFAULT_PARAMS), mesh: MESH, params: DEFAULT_PARAMS });
const microtasks = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve));

function runnerWithFakes() {
  const workers: FakeWorker[] = [];
  const outcomes: ReauthorJobOutcome[] = [];
  const runner = createReauthorJobRunner(() => {
    const worker = new FakeWorker();
    workers.push(worker);
    return worker;
  }, (outcome) => void outcomes.push(outcome));
  return { runner, workers, outcomes };
}

describe('ReauthorJobRunner', () => {
  it('normal-reauthor R11 a job is posted to a fresh worker and its answer comes back with its job id; the worker is ended after the answer', () => {
    const { runner, workers, outcomes } = runnerWithFakes();
    runner.post(request(7));
    expect(workers).toHaveLength(1);
    expect(workers[0]!.requests.map((posted) => posted.jobId)).toEqual([7]);
    workers[0]!.answer();
    expect(outcomes).toEqual([{ kind: 'done', jobId: 7, pixels: pixelsFor(DEFAULT_PARAMS) }]);
    expect(workers[0]!.terminated).toBe(true);
  });

  it('normal-reauthor R15 a failed answer, a crash and an unreadable answer each report the job as failed and end the worker', () => {
    for (const fail of [(worker: FakeWorker) => worker.answerFailed(), (worker: FakeWorker) => worker.crash(), (worker: FakeWorker) => worker.onmessageerror?.({})]) {
      const { runner, workers, outcomes } = runnerWithFakes();
      runner.post(request(3));
      fail(workers[0]!);
      expect(outcomes).toEqual([{ kind: 'failed', jobId: 3 }]);
      expect(workers[0]!.terminated).toBe(true);
    }
  });

  it('normal-reauthor R15 a worker that cannot be created or posted to reports the job as failed, never throws into the caller', async () => {
    const outcomes: ReauthorJobOutcome[] = [];
    const broken = createReauthorJobRunner(() => {
      throw new Error('no workers');
    }, (outcome) => void outcomes.push(outcome));
    expect(() => broken.post(request(1))).not.toThrow();
    await microtasks();
    expect(outcomes).toEqual([{ kind: 'failed', jobId: 1 }]);
  });

  it('normal-reauthor I6 after abort nothing is reported, whatever the old worker still sends', () => {
    const { runner, workers, outcomes } = runnerWithFakes();
    runner.post(request(1));
    runner.abort();
    expect(workers[0]!.terminated).toBe(true);
    workers[0]!.answer();
    workers[0]!.crash();
    expect(outcomes).toEqual([]);
  });

  it('normal-reauthor R11 posting a second job ends the first worker, whose late answer is not reported (at most one job)', () => {
    const { runner, workers, outcomes } = runnerWithFakes();
    runner.post(request(1));
    runner.post(request(2));
    expect(workers[0]!.terminated).toBe(true);
    workers[0]!.answer();
    expect(outcomes).toEqual([]);
    workers[1]!.answer();
    expect(outcomes.map((outcome) => outcome.jobId)).toEqual([2]);
  });

  it('normal-reauthor R21 abort with no job is harmless, and the runner can be used again after an abort', () => {
    const { runner, workers, outcomes } = runnerWithFakes();
    runner.abort();
    runner.post(request(1));
    runner.abort();
    runner.post(request(2));
    workers[1]!.answer();
    expect(outcomes.map((outcome) => outcome.jobId)).toEqual([2]);
  });
});

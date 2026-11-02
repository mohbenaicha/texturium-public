import { describe, expect, it } from 'vitest';
import { runSheetsTogether } from '../../../src/app/generate/runSheetsTogether';

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('runSheetsTogether', () => {
  it('custom R16 starts every task at once, before any of them has finished', async () => {
    const started: number[] = [];
    const gates = [deferred<string>(), deferred<string>(), deferred<string>(), deferred<string>()];
    const tasks = gates.map((gate, index) => () => {
      started.push(index);
      return gate.promise;
    });
    const running = runSheetsTogether(tasks, new AbortController().signal);
    expect(started).toEqual([0, 1, 2, 3]);
    gates.forEach((gate, index) => gate.resolve(`done ${index}`));
    expect(await running).toEqual([0, 1, 2, 3].map((index) => ({ status: 'done', value: `done ${index}` })));
  });

  it('custom R18 starts none once the signal is aborted, and says so for each', async () => {
    const controller = new AbortController();
    controller.abort();
    let started = 0;
    const results = await runSheetsTogether([() => { started += 1; return Promise.resolve(1); }, () => { started += 1; return Promise.resolve(2); }], controller.signal);
    expect(started).toBe(0);
    expect(results).toEqual([{ status: 'skipped' }, { status: 'skipped' }]);
  });

  it('custom R18 a task that aborts while starting stops the ones after it from starting', async () => {
    const controller = new AbortController();
    const started: number[] = [];
    const tasks = [0, 1, 2].map((index) => () => {
      started.push(index);
      if (index === 0) controller.abort();
      return Promise.resolve(index);
    });
    const results = await runSheetsTogether(tasks, controller.signal);
    expect(started).toEqual([0]);
    expect(results.map((result) => result.status)).toEqual(['done', 'skipped', 'skipped']);
  });

  it('custom R18 a task that throws or rejects does not reject the run nor stop the others', async () => {
    const results = await runSheetsTogether(
      [
        () => Promise.reject(new Error('boom')),
        () => { throw new Error('sync boom'); },
        () => Promise.resolve('fine'),
      ],
      new AbortController().signal,
    );
    expect(results[0]).toMatchObject({ status: 'threw' });
    expect(results[1]).toMatchObject({ status: 'threw' });
    expect(results[2]).toEqual({ status: 'done', value: 'fine' });
  });
});

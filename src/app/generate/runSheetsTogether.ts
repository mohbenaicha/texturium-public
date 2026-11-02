export type Settled<T> = { status: 'done'; value: T } | { status: 'threw'; error: unknown } | { status: 'skipped' };

// Custom R16, R18: starts every task at once (no cap); once the signal is aborted no further task is started. Never rejects: a task that
// throws or rejects is reported as `threw` and the others carry on. Knows nothing about what a task is.
export async function runSheetsTogether<T>(tasks: (() => Promise<T>)[], signal: AbortSignal): Promise<Settled<T>[]> {
  const running = tasks.map((task): Promise<Settled<T>> => {
    if (signal.aborted) return Promise.resolve({ status: 'skipped' });
    try {
      return task().then(
        (value): Settled<T> => ({ status: 'done', value }),
        (error: unknown): Settled<T> => ({ status: 'threw', error }),
      );
    } catch (error) {
      return Promise.resolve({ status: 'threw', error });
    }
  });
  return Promise.all(running);
}

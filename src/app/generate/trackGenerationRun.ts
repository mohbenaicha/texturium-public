// Generate R25: the life of one run, the same for every kind: the panel runs, the log row ends, and the panel is settled unless the project was left.
import type { StoreApi } from 'zustand';
import type { GenerateState, RunError, RunLogActions, RunStep } from '../../generation';
import type { RunPreviews } from './collectRunPreviews';

export const describeRunError = (error: RunError): { message: string; details?: string } => ({ message: error.message, ...(error.details === undefined ? {} : { details: error.details }) });

interface FailedOutcome {
  ok: false;
  error: RunError;
}
type RunResult<Value, Failure extends FailedOutcome> = { ok: true; value: Value } | Failure;

export interface TrackedRun<Value, Failure extends FailedOutcome> {
  panel: StoreApi<GenerateState>;
  log: Pick<RunLogActions, 'finish'>;
  logId: string; // the row the caller opened or resumed
  isCurrentRun: () => boolean; // false once the project was left: nothing more is written to the panel
  previews: RunPreviews;
  execute: (report: (step: RunStep, fraction: number) => void) => Promise<RunResult<Value, Failure>>;
  afterRowEnd?: (value: Value) => void; // after a success, also when the project was left
  onSuccess: (value: Value, isCurrent: boolean) => string | null; // the notice to show, null for none; ignored when the project was left
  failedSheetsOf?: (failure: Failure) => number[];
}

// Resolves with the failure only when Retry should be offered, otherwise null. A throw of the run does not reject.
export async function trackGenerationRun<Value, Failure extends FailedOutcome>(run: TrackedRun<Value, Failure>): Promise<Failure | null> {
  const { panel, log, logId, isCurrentRun, previews } = run;
  panel.getState().beginRun();
  let outcome: RunResult<Value, Failure>;
  try {
    outcome = await run.execute((step, fraction) => {
      if (isCurrentRun()) panel.getState().setStep(step, fraction);
    });
  } catch (error) {
    // R25: an unexpected throw ends the row and shows the panel's failure, so the host's run state is always cleaned up
    await previews.settle();
    const message = error instanceof Error ? error.message : 'The run failed unexpectedly.';
    log.finish(logId, 'failed', { message });
    if (isCurrentRun()) panel.getState().failRun({ category: 'engine', retryable: false, message });
    return null;
  }
  await previews.settle();
  if (outcome.ok) log.finish(logId, 'done');
  else log.finish(logId, outcome.error.category === 'aborted' ? 'cancelled' : 'failed', outcome.error.category === 'aborted' ? undefined : describeRunError(outcome.error));
  if (outcome.ok) run.afterRowEnd?.(outcome.value);

  if (!isCurrentRun()) {
    if (outcome.ok) run.onSuccess(outcome.value, false);
    return null;
  }
  const after = panel.getState();
  if (outcome.ok) {
    after.clearRun();
    const notice = run.onSuccess(outcome.value, true);
    if (notice !== null) after.setNotice(notice);
    return null;
  }
  if (outcome.error.category === 'aborted') {
    after.clearRun();
    return null;
  }
  after.failRun(outcome.error, run.failedSheetsOf?.(outcome));
  return outcome;
}

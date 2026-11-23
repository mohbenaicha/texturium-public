import type { RunError, RunStep } from '../../generation';
import type { SheetJob } from './customTypes';
import type { SheetOutcome } from './generateOneSheet';
import type { Settled } from './runSheetsTogether';

export interface SheetsFailure {
  error: RunError;
  step: RunStep;
  sheets: number[];
}

const CANCELLED: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };

// Custom R18 (also mask-generation R21): what went wrong in a batch of sheets that were asked at once, or null when every one is in. Retry is offered when any failed
// sheet can be asked again; the other failures stay in the details. After Cancel the whole batch is a cancellation.
export function collectSheetFailures(settled: Settled<SheetOutcome>[], asked: SheetJob[], signal: AbortSignal): SheetsFailure | null {
  const failures = settled.flatMap((result, position): SheetsFailure[] => {
    const job = asked[position]!;
    if (result.status === 'done') return result.value.ok ? [] : [{ error: result.value.error, step: result.value.step, sheets: [job.index] }];
    if (result.status === 'skipped') return [{ error: CANCELLED, step: 'generate', sheets: [job.index] }];
    const details = result.error instanceof Error ? result.error.message : String(result.error);
    return [{ error: { category: 'engine', retryable: true, message: `Image ${job.index + 1}: the request could not be made.`, details }, step: 'generate', sheets: [job.index] }];
  });
  if (signal.aborted) return { error: CANCELLED, step: 'generate', sheets: failures.flatMap((failure) => failure.sheets) };
  if (failures.length === 0) return null;
  const shown = failures.find((failure) => failure.error.retryable) ?? failures[0]!;
  const details = failures.length === 1 ? shown.error.details : failures.map((failure) => failure.error.message).join('\n');
  return { error: details === undefined ? shown.error : { ...shown.error, details }, step: shown.step, sheets: failures.flatMap((failure) => failure.sheets) };
}

import { describe, expect, it } from 'vitest';
import { runErrorCancelled, runErrorFromRejectedImage } from '../../src/app/generateRunErrors';

describe('runErrorCancelled and runErrorFromRejectedImage', () => {
  it('R10 a cancel is aborted, not retryable, "Cancelled."', () => {
    expect(runErrorCancelled()).toStrictEqual({ category: 'aborted', retryable: false, message: 'Cancelled.' });
  });

  it('R9 a rejected picture is a retryable validation error that keeps the engine message and detail', () => {
    expect(runErrorFromRejectedImage({ code: 'out-of-memory', message: 'too big', detail: 'gpu' })).toStrictEqual({ category: 'validation', retryable: true, message: 'too big', details: 'gpu' });
  });

  it('R10 an abort of the check stays a cancel', () => {
    expect(runErrorFromRejectedImage({ code: 'aborted', message: 'stopped' })).toStrictEqual({ category: 'aborted', retryable: false, message: 'stopped' });
  });
});

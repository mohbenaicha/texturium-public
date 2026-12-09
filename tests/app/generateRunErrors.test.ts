import { describe, expect, it } from 'vitest';
import { runErrorFromEngine, runErrorFromKey, runErrorFromProvider, runErrorFromRejectedImage, runErrorFromStore } from '../../src/app/generateRunErrors';

describe('runErrorFromProvider (R9)', () => {
  it('R9 keeps the category, retry flag, text, details and wait', () => {
    expect(runErrorFromProvider({ category: 'rate-limit', retryable: true, message: 'Slow down.', details: 'x', retryAfterMs: 5000, status: 429 })).toEqual({ category: 'rate-limit', retryable: true, message: 'Slow down.', details: 'x', retryAfterMs: 5000 });
  });

  it('R9 leaves out details and wait when there are none', () => {
    expect(runErrorFromProvider({ category: 'auth', retryable: false, message: 'Key rejected.' })).toEqual({ category: 'auth', retryable: false, message: 'Key rejected.' });
  });
});

describe('runErrorFromEngine (R9, R10)', () => {
  it('R9 an engine failure is an engine error with its detail, retryable only for resource problems', () => {
    expect(runErrorFromEngine({ code: 'out-of-memory', message: 'No memory.', detail: 'gpu' })).toEqual({ category: 'engine', retryable: true, message: 'No memory.', details: 'gpu' });
    expect(runErrorFromEngine({ code: 'context-lost', message: 'Lost.' })).toMatchObject({ category: 'engine', retryable: true });
    expect(runErrorFromEngine({ code: 'no-uvs', message: 'No UVs.' })).toMatchObject({ category: 'engine', retryable: false });
    expect(runErrorFromEngine({ code: 'atlas-size-unsupported', message: 'Size.' })).toMatchObject({ category: 'engine', retryable: false });
  });

  it('R9 a returned image the engine cannot read is a retryable validation error', () => {
    expect(runErrorFromRejectedImage({ code: 'internal', message: 'The returned file is not a readable image.' })).toEqual({ category: 'validation', retryable: true, message: 'The returned file is not a readable image.' });
  });

  it('custom-cameras R11 a camera that sees none of the model is a validation error that cannot be retried', () => {
    expect(runErrorFromEngine({ code: 'view-empty', message: 'Camera 2 sees none of the model.' })).toEqual({ category: 'validation', retryable: false, message: 'Camera 2 sees none of the model.' });
  });

  it('R10 an engine abort is aborted and not retryable', () => {
    expect(runErrorFromEngine({ code: 'aborted', message: 'Stopped.' })).toMatchObject({ category: 'aborted', retryable: false });
  });
});

describe('runErrorFromStore (R9)', () => {
  it('R9 a storage failure is storage-failed with the store\'s words; a full disk or unavailable storage can be retried', () => {
    expect(runErrorFromStore({ code: 'quota-exceeded', message: 'The disk is full.' })).toEqual({ category: 'storage-failed', retryable: true, message: 'The disk is full.' });
    expect(runErrorFromStore({ code: 'storage-unavailable', message: 'No storage.' })).toMatchObject({ retryable: true });
    expect(runErrorFromStore({ code: 'locked-by-other-tab', message: 'Locked.' })).toMatchObject({ category: 'storage-failed', retryable: false });
  });
});

describe('runErrorFromKey (R14)', () => {
  it('R14 a cancelled password prompt is aborted', () => {
    expect(runErrorFromKey({ code: 'password-cancelled', message: 'No password was entered.' })).toMatchObject({ category: 'aborted', retryable: false });
  });

  it('R14 any other key problem is a retryable auth error with the fixed text', () => {
    expect(runErrorFromKey({ code: 'wrong-password', message: 'That password is not right.' })).toEqual({ category: 'auth', retryable: true, message: 'That password is not right.' });
  });
});

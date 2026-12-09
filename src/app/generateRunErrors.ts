import type { ProviderError, RunError } from '../generation';
import type { KeyError, Provider } from '../keys';
import type { EngineError, EngineErrorCode } from '../projection/engine';
import type { StoreError } from '../projects/storeError';

// R9: a failure the user can try again without changing anything (a resource ran out) versus one that needs different inputs.
const RETRYABLE_ENGINE_CODES: ReadonlySet<EngineErrorCode> = new Set<EngineErrorCode>(['out-of-memory', 'context-lost', 'internal']);

// R9: a provider error as the panel shows it: the fields it already has.
export function runErrorFromProvider(error: ProviderError): RunError {
  const run: RunError = { category: error.category, retryable: error.retryable, message: error.message };
  if (error.details !== undefined) run.details = error.details;
  if (error.retryAfterMs !== undefined) run.retryAfterMs = error.retryAfterMs;
  return run;
}

const PROVIDER_NAMES: Record<Provider, string> = { gemini: 'Gemini', openai: 'OpenAI', openrouter: 'OpenRouter' };

// R14: the key a step needs is not in the vault.
export function runErrorKeyMissing(provider: Provider): RunError {
  return { category: 'auth', retryable: false, message: `Add a ${PROVIDER_NAMES[provider]} key in Settings.` };
}

// R9, R10: an engine failure. An abort is a cancel, a wrong-shaped returned image and a user view of nothing (custom-cameras R11)
// are validation errors, the rest are engine errors.
export function runErrorFromEngine(error: EngineError): RunError {
  const detail = error.detail === undefined ? {} : { details: error.detail };
  if (error.code === 'aborted') return { category: 'aborted', retryable: false, message: error.message, ...detail };
  if (error.code === 'aspect-mismatch') return { category: 'validation', retryable: true, message: error.message, ...detail };
  if (error.code === 'view-empty') return { category: 'validation', retryable: false, message: error.message, ...detail };
  return { category: 'engine', retryable: RETRYABLE_ENGINE_CODES.has(error.code), message: error.message, ...detail };
}

// R9: a returned picture the engine rejects is a validation error that can be asked for anew; an abort stays a cancel.
export function runErrorFromRejectedImage(error: EngineError): RunError {
  const run = runErrorFromEngine(error);
  return run.category === 'aborted' ? run : { ...run, category: 'validation', retryable: true };
}

// R10: what a run that was cancelled ends with.
export function runErrorCancelled(): RunError {
  return { category: 'aborted', retryable: false, message: 'Cancelled.' };
}

// R9: a storage failure; a full disk or storage that is briefly unavailable can be retried after the person frees space.
export function runErrorFromStore(error: StoreError): RunError {
  return { category: 'storage-failed', retryable: error.code === 'quota-exceeded' || error.code === 'storage-unavailable', message: error.message };
}

// R14: a vault problem before any request. A cancelled password prompt is a cancel; anything else is an auth problem to try again.
export function runErrorFromKey(error: KeyError): RunError {
  if (error.code === 'password-cancelled') return { category: 'aborted', retryable: false, message: error.message };
  return { category: 'auth', retryable: true, message: error.message };
}

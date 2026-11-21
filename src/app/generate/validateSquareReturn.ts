import type { Result, RunError } from '../../generation';
import type { validateReturned } from '../../projection/engine';
import { runErrorFromEngine } from '../generateRunErrors';

export interface ReturnedSize {
  width: number;
  height: number;
}

// normal-map R9: the returned image must decode and be square within 1% (generate's aspect rule); its size is kept as returned.
export async function validateSquareReturn(image: Blob, validate: typeof validateReturned): Promise<Result<ReturnedSize, RunError>> {
  const checked = await validate(image, { aspect: 1 });
  if (checked.ok) return { ok: true, value: { width: checked.value.width, height: checked.value.height } };
  const error = runErrorFromEngine(checked.error);
  return { ok: false, error: error.category === 'aborted' ? error : { ...error, category: 'validation', retryable: true } };
}

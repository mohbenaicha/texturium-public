import type { Result, RunError } from '../../generation';
import type { validateReturned } from '../../projection/engine';
import { runErrorFromRejectedImage } from '../generateRunErrors';

export interface ReturnedSize {
  width: number;
  height: number;
}

// normal-map R9 (amended 2026-12-10): the returned image must decode; its size is kept as returned.
export async function validateSquareReturn(image: Blob, validate: typeof validateReturned): Promise<Result<ReturnedSize, RunError>> {
  const checked = await validate(image);
  if (checked.ok) return { ok: true, value: { width: checked.value.width, height: checked.value.height } };
  return { ok: false, error: runErrorFromRejectedImage(checked.error) };
}

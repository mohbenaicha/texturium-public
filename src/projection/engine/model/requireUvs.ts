import type { Result } from '../errors';
import type { LoadedModel } from './modelTypes';

// R45: capture and camera selection call this first; a model without UVs cannot be used for generation.
export function requireUvs(model: LoadedModel): Result<LoadedModel> {
  if (model.meshRecord.uvSource === 'none' || model.geometry.getAttribute('uv') === undefined) {
    return {
      ok: false,
      error: { code: 'no-uvs', message: 'This model has no UVs. Generate UVs before generating a texture.' },
    };
  }
  return { ok: true, value: model };
}

import { findCatalogModel, listAtlasSizes, optionsForModel, pickEnhancerModel, type GenerateState } from '../generation';
import type { GenerateCheckpoint, GenerateInputs } from './generateFlow';

/** Generate R19: the panel's fields as the inputs of one run; null when the model, its output size or the enhancer cannot be found (the panel would have refused). */
export function buildGenerateInputs(projectId: string, state: GenerateState, resume?: GenerateCheckpoint): GenerateInputs | null {
  const { provider, modelId, resolutionKey } = state;
  const model = findCatalogModel(state.catalog, provider, modelId);
  const enhancer = pickEnhancerModel(state);
  if (provider === null || modelId === null || resolutionKey === null || model === null || enhancer === null) return null;
  const output = optionsForModel(model, state.maxTextureSize).resolutions.find((option) => option.key === resolutionKey);
  const atlas = listAtlasSizes(state.maxTextureSize).find((option) => option.key === state.atlasKey);
  if (output === undefined || atlas === undefined) return null;
  const enhancerLevel = findCatalogModel(state.catalog, enhancer.provider, enhancer.modelId)?.enhancerLevel ?? null;
  return {
    projectId,
    prompt: state.prompt,
    references: state.references.map((reference) => reference.blob),
    provider,
    modelId,
    resolutionKey,
    sizePx: output.sizePx,
    atlasSizePx: atlas.sizePx,
    quality: state.quality,
    enhancer,
    enhancerLevel,
    ...(resume === undefined ? {} : { resume }),
  };
}

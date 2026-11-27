import type { Provider } from '../../keys';
import type { GenerateState, ModelCatalog } from '../generateStore';
import { DEFAULT_ATLAS_KEY, listAtlasSizes, type AtlasKey } from './atlasSizes';
import { findCatalogModel } from './findCatalogModel';
import { DEFAULT_IMAGE_MODEL } from './knownModels';
import { chooseQualityLevel, optionsForModel } from './optionsForModel';

export type Selection = Pick<GenerateState, 'provider' | 'modelId' | 'resolutionKey' | 'quality'>;
export const NO_SELECTION: Selection = { provider: null, modelId: null, resolutionKey: null, quality: null };

// R4, R5: the output size and level for a model: the current ones when the model offers them, else the smallest size; else the model's default level.
export function settleSelection(catalog: ModelCatalog, maxTextureSize: number, provider: Provider, modelId: string, current: Selection): Selection {
  const info = findCatalogModel(catalog, provider, modelId);
  if (info === null) return NO_SELECTION;
  const { resolutions } = optionsForModel(info, maxTextureSize);
  const keys = resolutions.map((option) => option.key);
  const resolutionKey = current.resolutionKey !== null && keys.includes(current.resolutionKey) ? current.resolutionKey : (keys[0] ?? null);
  return { provider, modelId, resolutionKey, quality: chooseQualityLevel(info, current.quality ?? '') };
}

// A chosen model that the list lacks stays chosen (a saved choice survives a list that is still loading); it settles when it is listed.
// With no model chosen, the default model (R4) is taken as soon as the list has it. Empty: the selection stays as it is.
export function settleChosenOrDefaultModel(catalog: ModelCatalog, maxTextureSize: number, current: Selection): Partial<Selection> {
  const { provider, modelId } = current;
  const wanted = provider !== null && modelId !== null ? { provider, id: modelId } : DEFAULT_IMAGE_MODEL;
  return findCatalogModel(catalog, wanted.provider, wanted.id) !== null ? settleSelection(catalog, maxTextureSize, wanted.provider, wanted.id, current) : {};
}

// R16: the atlas size stays unless the device cannot make it; then the default (1K), else the largest the device can make. A device size not yet known (0) changes nothing.
export function settleAtlasKey(current: AtlasKey, maxTextureSize: number): AtlasKey {
  const keys = listAtlasSizes(maxTextureSize).map((option) => option.key);
  if (keys.length === 0 || keys.includes(current)) return current;
  return keys.includes(DEFAULT_ATLAS_KEY) ? DEFAULT_ATLAS_KEY : keys[keys.length - 1]!;
}

import type { Provider } from '../../keys';
import type { ModelCatalog } from '../generateStore';
import type { ProviderModelRecord } from './modelTypes';

export const findCatalogModel = (catalog: ModelCatalog, provider: Provider | null, modelId: string | null): ProviderModelRecord | null =>
  provider === null || modelId === null ? null : (catalog[provider].find((model) => model.id === modelId) ?? null);

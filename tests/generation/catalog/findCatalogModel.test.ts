import { describe, expect, it } from 'vitest';
import { findCatalogModel } from '../../../src/generation/catalog/findCatalogModel';
import type { ProviderModelRecord } from '../../../src/generation/catalog/modelTypes';

const model: ProviderModelRecord = { provider: 'openai', id: 'one', role: 'image', displayName: 'One', verified: false, resolutions: [], qualityLevels: [] };
const catalog = { gemini: [], openai: [model], openrouter: [] };

describe('findCatalogModel (generate R4)', () => {
  it('generate R4 finds a listed model under its own provider only', () => {
    expect(findCatalogModel(catalog, 'openai', 'one')).toBe(model);
    expect(findCatalogModel(catalog, 'gemini', 'one')).toBeNull();
    expect(findCatalogModel(catalog, 'openai', 'two')).toBeNull();
  });

  it('generate R4 is null with no provider or no model chosen', () => {
    expect(findCatalogModel(catalog, null, 'one')).toBeNull();
    expect(findCatalogModel(catalog, 'openai', null)).toBeNull();
  });
});

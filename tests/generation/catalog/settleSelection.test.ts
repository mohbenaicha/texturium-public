import { describe, expect, it } from 'vitest';
import { findKnownModel } from '../../../src/generation/catalog/knownModels';
import type { ProviderModelRecord } from '../../../src/generation/catalog/modelTypes';
import { NO_SELECTION, settleAtlasKey, settleChosenOrDefaultModel, settleSelection } from '../../../src/generation/catalog/settleSelection';

const known = (provider: 'gemini' | 'openai', id: string): ProviderModelRecord => {
  const entry = findKnownModel(provider, id);
  if (entry === null) throw new Error(`${id} is not in the table`);
  return entry;
};
const NANO = known('gemini', 'gemini-nano-banana-2.1');
const SUNBURST = known('openai', 'gpt-image-2.5-sunburst');
const catalog = { gemini: [NANO], openai: [SUNBURST], openrouter: [] };

describe('settleSelection (generate R4, R5)', () => {
  it('generate R4 keeps an offered size and level, else takes the smallest size and the default level', () => {
    expect(settleSelection(catalog, 8192, 'gemini', NANO.id, { ...NO_SELECTION, resolutionKey: '4K', quality: 'high' })).toEqual({ provider: 'gemini', modelId: NANO.id, resolutionKey: '4K', quality: 'high' });
    expect(settleSelection(catalog, 8192, 'gemini', NANO.id, NO_SELECTION)).toEqual({ provider: 'gemini', modelId: NANO.id, resolutionKey: '1K', quality: 'minimal' });
  });

  it('generate R4 an unlisted model gives no selection', () => {
    expect(settleSelection(catalog, 8192, 'gemini', 'nothing', NO_SELECTION)).toEqual(NO_SELECTION);
  });

  it('generate R4 with no model chosen takes the default model when listed, else changes nothing', () => {
    expect(settleChosenOrDefaultModel(catalog, 8192, NO_SELECTION)).toMatchObject({ provider: 'openai', modelId: SUNBURST.id });
    expect(settleChosenOrDefaultModel({ gemini: [NANO], openai: [], openrouter: [] }, 8192, NO_SELECTION)).toEqual({});
  });

  it('generate R4 a chosen model the list lacks changes nothing, so the default does not replace it', () => {
    expect(settleChosenOrDefaultModel(catalog, 8192, { provider: 'gemini', modelId: 'gone', resolutionKey: '4K', quality: 'high' })).toEqual({});
  });
});

describe('settleAtlasKey (generate R16)', () => {
  it('generate R16 keeps a size the device can make, else takes 1K; an unknown device size changes nothing', () => {
    expect(settleAtlasKey('2K', 4096)).toBe('2K');
    expect(settleAtlasKey('4K', 2048)).toBe('1K');
    expect(settleAtlasKey('4K', 0)).toBe('4K');
  });
});

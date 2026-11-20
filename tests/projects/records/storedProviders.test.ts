import { describe, expect, it } from 'vitest';
import { PROVIDERS } from '../../../src/keys';
import { CACHED_PROVIDERS, readAppSettings } from '../../../src/projects/records/appSettingsRecord';
import { STORED_PROVIDERS } from '../../../src/projects/records/storedProviders';

describe('stored providers (generate R43)', () => {
  it('R43 the stored provider names equal the key module\'s, so a new provider cannot be left out of a record reader', () => {
    expect([...STORED_PROVIDERS]).toEqual([...PROVIDERS]);
  });

  it('R43 an enhancer choice that names openrouter is read, not dropped', () => {
    expect(readAppSettings({ enhancer: { provider: 'openrouter', modelId: 'm' } }).enhancer).toEqual({ provider: 'openrouter', modelId: 'm' });
    expect(readAppSettings({ enhancer: { provider: 'nobody', modelId: 'm' } }).enhancer).toBeNull();
  });

  it('R44 the model list cache holds only providers whose list is fetched, so a removed OpenRouter model cannot linger in it', () => {
    expect([...CACHED_PROVIDERS]).toEqual(['gemini', 'openai']);
    const catalog = { fetchedAt: '2026-11-18T09:00:00.000Z', gemini: [], openai: [], openrouter: [{ id: 'vendor/old-model' }] };
    expect(readAppSettings({ catalog }).catalog).toEqual({ fetchedAt: catalog.fetchedAt, gemini: [], openai: [] });
  });
});

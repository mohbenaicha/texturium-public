import { describe, expect, it } from 'vitest';
import { findKnownModel } from '../../src/generation/catalog/knownModels';
import type { ProviderModelRecord } from '../../src/generation/catalog/modelTypes';
import { createGenerateStore, type ReferenceImage } from '../../src/generation/generateStore';

const known = (provider: 'gemini' | 'openai', id: string): ProviderModelRecord => {
  const entry = findKnownModel(provider, id);
  if (entry === null) throw new Error(`${id} is not in the table`);
  return entry;
};
const FLASH = known('gemini', 'gemini-3.1-flash-image');
const SUNBURST = known('openai', 'gpt-image-2.5-sunburst');
const THREE_IMAGES: ProviderModelRecord = { ...FLASH, maxReferenceImages: 3 };

const image = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 64, height: 64, blob: new Blob(['x'], { type: 'image/png' }) });
const ids = (references: ReferenceImage[]): string[] => references.map((reference) => reference.id);

describe('generateStore: how many references a model takes (generate R4, custom R13)', () => {
  it('generate R4 a model taking 3 images accepts 2 references, counting a repeated id once, and reports the rest refused', () => {
    const store = createGenerateStore();
    store.getState().setMaxTextureSize(8192);
    store.getState().setCatalog({ gemini: [THREE_IMAGES], openai: [], openrouter: [] });
    store.getState().selectModel('gemini', THREE_IMAGES.id);
    expect(store.getState().addReferences([image('a'), image('a'), image('b'), image('c')])).toEqual({ added: 2, refused: 1 });
    expect(ids(store.getState().references)).toEqual(['a', 'b']);
    expect(store.getState().addReferences([image('a'), image('d')])).toEqual({ added: 0, refused: 1 });
    expect(ids(store.getState().references)).toEqual(['a', 'b']);
  });

  it("custom R13 in Custom the lead sheet's model limits the references, in Standard the panel's model does", () => {
    const wide: ProviderModelRecord = { ...SUNBURST, maxReferenceImages: 16 };
    const settings = { provider: 'gemini' as const, modelId: THREE_IMAGES.id, resolutionKey: '1K' as const, quality: null };
    const store = createGenerateStore();
    store.getState().setMaxTextureSize(8192);
    store.getState().setCatalog({ gemini: [THREE_IMAGES], openai: [wide], openrouter: [] });
    store.getState().selectModel('openai', wide.id);
    store.getState().confirmCustomPlan({ sheets: [{ cameras: [0], settings }], aux: null });
    expect(store.getState().addReferences([image('a'), image('b'), image('c')])).toEqual({ added: 3, refused: 0 });
    for (const id of ['a', 'b', 'c']) store.getState().removeReference(id);
    store.getState().setMode('custom');
    expect(store.getState().addReferences([image('a'), image('b'), image('c')])).toEqual({ added: 2, refused: 1 });
  });
});

describe('generateStore: atlas size against the device (generate R16)', () => {
  const chosen4K = () => {
    const store = createGenerateStore();
    store.getState().setMaxTextureSize(8192);
    store.getState().setAtlasKey('4K');
    return store;
  };

  it('generate R16 a device smaller than the chosen atlas size falls back to 1K', () => {
    const store = chosen4K();
    store.getState().setMaxTextureSize(2048);
    expect(store.getState().atlasKey).toBe('1K');
  });

  it('generate R16 a device size of 0 (not known) changes nothing', () => {
    const store = chosen4K();
    store.getState().setMaxTextureSize(0);
    expect(store.getState().atlasKey).toBe('4K');
  });
});

describe('generateStore: a saved model the list lacks (generate R4)', () => {
  it('generate R4 stays chosen, then settles when setCatalog lists it', () => {
    const store = createGenerateStore();
    store.getState().setMaxTextureSize(8192);
    store.getState().restoreSettings({ prompt: '', references: [], provider: 'gemini', modelId: FLASH.id, resolutionKey: '4K', atlasKey: '1K', atlasRender: 'grey', tileBorder: true, quality: 'high' });
    store.getState().setCatalog({ gemini: [], openai: [SUNBURST], openrouter: [] });
    expect(store.getState()).toMatchObject({ provider: 'gemini', modelId: FLASH.id, resolutionKey: '4K', quality: 'high' });
    store.getState().setCatalog({ gemini: [{ ...FLASH, resolutions: [{ key: '1K', sizePx: 1024 }] }], openai: [SUNBURST], openrouter: [] });
    expect(store.getState()).toMatchObject({ provider: 'gemini', modelId: FLASH.id, resolutionKey: '1K', quality: 'high' });
  });
});

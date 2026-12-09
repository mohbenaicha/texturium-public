import { describe, expect, it } from 'vitest';
import { findKnownModel } from '../../src/generation/catalog/knownModels';
import type { ProviderModelRecord } from '../../src/generation/catalog/modelTypes';
import { createGenerateStore, type GenerateState, type ReferenceImage } from '../../src/generation/generateStore';
import type { SavedPanelSettings } from '../../src/generation/savedPanelSettings';

const known = (provider: 'gemini' | 'openai', id: string): ProviderModelRecord => {
  const entry = findKnownModel(provider, id);
  if (entry === null) throw new Error(`${id} is not in the table`);
  return entry;
};
const FLASH = known('gemini', 'gemini-3.1-flash-image');
const CATALOG = { gemini: [FLASH], openai: [], openrouter: [] };

const image = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 64, height: 64, blob: new Blob(['x'], { type: 'image/png' }) });
const EDIT = { blob: new Blob(['y'], { type: 'image/png' }), width: 32, height: 32 };
const SAVED: SavedPanelSettings = { prompt: 'p', references: [], provider: 'gemini', modelId: FLASH.id, resolutionKey: '1K', atlasKey: '1K', atlasRender: 'grey', tileBorder: true, quality: 'high' };

function setup() {
  const store = createGenerateStore();
  store.getState().setMaxTextureSize(8192);
  store.getState().setCatalog(CATALOG);
  store.getState().selectModel('gemini', FLASH.id);
  const notifications = (act: (state: GenerateState) => unknown): number => {
    let count = 0;
    const unsubscribe = store.subscribe(() => { count += 1; });
    act(store.getState());
    unsubscribe();
    return count;
  };
  return { store, notifications };
}
const withSource = (state: GenerateState): void => state.setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });

describe('generateStore: how often an action notifies its subscribers', () => {
  it('generate R4 addReferences notifies once, also when it accepts nothing', () => {
    const { notifications } = setup();
    expect(notifications((s) => s.addReferences([image('a')]))).toBe(1);
    expect(notifications((s) => s.addReferences([image('a')]))).toBe(1);
  });

  it('generate R4 removeReference notifies once for a known and for an unknown id', () => {
    const { store, notifications } = setup();
    store.getState().addReferences([image('a')]);
    expect(notifications((s) => s.removeReference('nobody'))).toBe(1);
    expect(notifications((s) => s.removeReference('a'))).toBe(1);
  });

  it('reference-editor R18 replaceReference notifies once for a pristine or edited reference and not at all for an unknown id', () => {
    const { store, notifications } = setup();
    store.getState().addReferences([image('a')]);
    expect(notifications((s) => s.replaceReference('nobody', EDIT))).toBe(0);
    expect(notifications((s) => s.replaceReference('a', EDIT))).toBe(1);
    expect(notifications((s) => s.replaceReference('a', EDIT))).toBe(1);
  });

  it('reference-editor R2 restoreReference notifies once for an edited reference and not at all for a pristine or unknown one', () => {
    const { store, notifications } = setup();
    store.getState().addReferences([image('a')]);
    expect(notifications((s) => s.restoreReference('a'))).toBe(0);
    expect(notifications((s) => s.restoreReference('nobody'))).toBe(0);
    store.getState().replaceReference('a', EDIT);
    expect(notifications((s) => s.restoreReference('a'))).toBe(1);
  });

  it('generate R4 selectModel notifies once for a listed model and not at all for an unlisted one', () => {
    const { notifications } = setup();
    expect(notifications((s) => s.selectModel('gemini', 'nothing'))).toBe(0);
    expect(notifications((s) => s.selectModel('gemini', FLASH.id))).toBe(1);
  });

  it('normal-map R1 setChannel notifies once for an available channel and not at all for the same or an unavailable one', () => {
    const { notifications } = setup();
    expect(notifications((s) => s.setChannel('albedo'))).toBe(0);
    expect(notifications((s) => s.setChannel('normal'))).toBe(0);
    notifications(withSource);
    expect(notifications((s) => s.setChannel('normal'))).toBe(1);
  });

  it('normal-map R3 setSceneState notifies once, also when the chosen channel falls back to Albedo', () => {
    const { store, notifications } = setup();
    expect(notifications(withSource)).toBe(1);
    store.getState().setChannel('normal');
    expect(notifications((s) => s.setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'none' } }))).toBe(1);
    expect(store.getState().channel).toBe('albedo');
  });

  it('generate R4 setResolution notifies once for an offered size and not at all for one not offered', () => {
    const { store, notifications } = setup();
    store.getState().setCatalog({ gemini: [{ ...FLASH, resolutions: [{ key: '1K', sizePx: 1024 }] }], openai: [], openrouter: [] });
    expect(notifications((s) => s.setResolution('4K'))).toBe(0);
    expect(notifications((s) => s.setResolution('1K'))).toBe(1);
  });

  it('generate R5 setQuality notifies once for an offered level and not at all for one not offered', () => {
    const { notifications } = setup();
    expect(notifications((s) => s.setQuality('ultra'))).toBe(0);
    expect(notifications((s) => s.setQuality('high'))).toBe(1);
  });

  it('generate R4 setCatalog notifies once', () => {
    const { notifications } = setup();
    expect(notifications((s) => s.setCatalog(CATALOG))).toBe(1);
  });

  it('generate R16 setMaxTextureSize notifies once', () => {
    const { notifications } = setup();
    expect(notifications((s) => s.setMaxTextureSize(2048))).toBe(1);
  });

  it('generate R22 restoreSettings notifies three times without a Detail value and four times with one', () => {
    const { store, notifications } = setup();
    expect(notifications((s) => s.restoreSettings(SAVED))).toBe(3);
    expect(notifications((s) => s.restoreSettings({ ...SAVED, normalDetail: 4 }))).toBe(4);
    expect(store.getState().normalDetail).toBe(4);
  });
});

describe('generateStore: the members it starts with', () => {
  it('generate R22 a new store has exactly this list of state members and actions', () => {
    expect(Object.keys(createGenerateStore().getState()).sort()).toEqual([
      'addReferences', 'albedoInForce', 'atlasKey', 'atlasRender', 'beginRun', 'beginUnwrap', 'catalog', 'channel', 'clearRun', 'clearUnwrap', 'confirmCustomPlan', 'customPlan', 'customSetups',
      'deleteCustomSetup', 'enhancer', 'enhancerSnapshot', 'error', 'failRun', 'failUnwrap', 'failedSheets', 'fraction', 'hasKey', 'hasModel', 'hasUvs', 'maxTextureSize', 'mode', 'modelId',
      'normalDetail', 'normalPanelOpen', 'notice', 'prompt', 'provider', 'quality', 'readOnly', 'references', 'removeReference', 'replaceCurrentMasks', 'replaceReference', 'resolutionKey',
      'restoreReference', 'restoreSettings', 'saveCustomSetup', 'selectModel', 'setAtlasKey', 'setAtlasRender', 'setBusy', 'setCatalog', 'setChannel', 'setEnhancer', 'setEnhancerSnapshot',
      'setHasKey', 'setMaxTextureSize', 'setMode', 'setNormalDetail', 'setNotice', 'setOpen', 'setPrompt', 'setQuality', 'setReplaceCurrentMasks', 'setResolution', 'setSceneState', 'setStep',
      'setTileBorder', 'setUnwrapProgress', 'setUpscale', 'sourceIsSquare', 'status', 'step', 'tileBorder', 'unwrap', 'upscale',
    ]);
  });
});

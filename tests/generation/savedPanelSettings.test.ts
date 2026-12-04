import { describe, expect, it } from 'vitest';
import { createGenerateStore, hasSavedSettingChanged, selectSavedSettings } from '../../src/generation';

describe('savedPanelSettings (generate R22)', () => {
  it('generate R22 custom-cameras R7 selects the 14 saved fields (upscale R2 added one), as the state holds them, and nothing else of the state', () => {
    const state = createGenerateStore().getState();
    const selected = selectSavedSettings(state);
    expect(Object.keys(selected).sort()).toEqual(
      ['atlasKey', 'atlasRender', 'channel', 'customPlan', 'mode', 'modelId', 'normalDetail', 'prompt', 'provider', 'quality', 'references', 'resolutionKey', 'tileBorder', 'upscale'],
    );
    for (const [key, value] of Object.entries(selected)) expect(value).toBe(state[key as keyof typeof selected]);
  });

  it('generate R22 a change is by identity: an equal but new list counts, the same values do not', () => {
    const state = createGenerateStore().getState();
    expect(hasSavedSettingChanged({ ...state }, state)).toBe(false);
    expect(hasSavedSettingChanged({ ...state, references: [...state.references] }, state)).toBe(true);
  });

  it('generate R22 a change of a field that is not saved does not count', () => {
    const state = createGenerateStore().getState();
    const running = { ...state, notice: 'a notice', status: 'running' as const };
    expect(hasSavedSettingChanged(running, state)).toBe(false);
  });
});

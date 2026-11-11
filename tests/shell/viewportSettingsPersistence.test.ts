import { describe, expect, it } from 'vitest';
import { loadViewportSettings, saveViewportSettings } from '../../src/shell/viewportSettingsPersistence';
import { DEFAULT_VIEWPORT_SETTINGS } from '../../src/viewport';
import { createTestStore } from '../projects/store/storeFixtures';

describe('viewport settings persistence', () => {
  it('R14 with nothing saved the defaults are used', async () => {
    const { store } = await createTestStore();
    expect(await loadViewportSettings(store)).toEqual(DEFAULT_VIEWPORT_SETTINGS);
  });

  it('R14 saved settings come back after a reload', async () => {
    const { store } = await createTestStore();
    const settings = { ...DEFAULT_VIEWPORT_SETTINGS, hdri: 'overcast', wireframe: true, environmentIntensity: 2 };
    expect((await saveViewportSettings(store, settings)).ok).toBe(true);
    expect(await loadViewportSettings(store)).toEqual(settings);
  });

  it('R14 stored values out of range are clamped when read', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { environmentIntensity: 99, environmentRotationDeg: -5 } });
    const loaded = await loadViewportSettings(store);
    expect(loaded.environmentIntensity).toBe(3);
    expect(loaded.environmentRotationDeg).toBe(0);
  });

  it('R14 saving viewport settings leaves the other app settings alone', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ lastOpenProjectId: 'id-1' });
    await saveViewportSettings(store, { ...DEFAULT_VIEWPORT_SETTINGS, autoRotate: true });
    expect((await store.loadAppSettings()).lastOpenProjectId).toBe('id-1');
  });
});

import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import { createTestStore } from './storeFixtures';

describe('app settings in the store', () => {
  it('R5 with nothing stored the defaults come back', async () => {
    const { store } = await createTestStore();
    expect(await store.loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('R5 saved settings load back, and a patch changes only the fields it names', async () => {
    const { store } = await createTestStore();
    expect(await store.saveAppSettings({ lastOpenProjectId: 'p1', enhancer: { provider: 'gemini', modelId: 'gemini-3-flash' } })).toEqual({ ok: true, value: undefined });
    expect(await store.saveAppSettings({ lastOpenProjectId: null })).toEqual({ ok: true, value: undefined });
    expect(await store.loadAppSettings()).toEqual({ ...DEFAULT_APP_SETTINGS, enhancer: { provider: 'gemini', modelId: 'gemini-3-flash' } });
  });

  it('custom-cameras R6 a patch may be made from the stored record, in the same transaction', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ lastOpenProjectId: 'p1' });
    const saved = await store.saveAppSettings((current) => ({ lastOpenProjectId: `${current.lastOpenProjectId}-next` }));
    expect(saved.ok).toBe(true);
    expect(await store.loadAppSettings()).toEqual({ ...DEFAULT_APP_SETTINGS, lastOpenProjectId: 'p1-next' });
  });

  it('R5 a viewport or catalog in the patch replaces the stored one whole', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ viewport: { hdri: 'studio', wireframe: true, autoRotate: true } });
    await store.saveAppSettings({ viewport: { wireframe: false } });
    expect((await store.loadAppSettings()).viewport).toEqual({ wireframe: false });
  });

  it('R5 settings that cannot be read give the defaults instead of an error', async () => {
    const { store, database } = await createTestStore();
    await database.run(['settings'], 'readwrite', (tx) => tx.putAt('settings', 'app', { lastOpenProjectId: 7, viewport: 'wide' }));
    expect(await store.loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
  });

  it('R5 when the database is gone loading gives the defaults and saving reports the failure', async () => {
    const { store, database } = await createTestStore();
    database.close();
    expect(await store.loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
    const saved = await store.saveAppSettings({ lastOpenProjectId: 'p1' });
    expect(saved.ok).toBe(false);
  });

  it('R5 settings are separate from projects: deleting every project leaves them', async () => {
    const { store } = await createTestStore();
    await store.saveAppSettings({ enhancer: { provider: 'openai', modelId: 'gpt-5' } });
    await store.deleteProjects(['nothing']);
    expect((await store.loadAppSettings()).enhancer).toEqual({ provider: 'openai', modelId: 'gpt-5' });
  });
});

import { describe, expect, it } from 'vitest';
import { createSettingsOperations } from '../../../src/projects/operations/settingsOperations';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import { createOperationsTest } from './operationsFixtures';

describe('createSettingsOperations', () => {
  it('projects R5 with nothing stored the settings are the defaults, including no last open project', async () => {
    const { context } = await createOperationsTest();
    const settings = await createSettingsOperations(context).loadAppSettings();
    expect(settings).toEqual(DEFAULT_APP_SETTINGS);
    expect(settings.lastOpenProjectId).toBeNull();
  });

  it('projects R5 the last open project is remembered, and closing it explicitly clears it', async () => {
    const { context } = await createOperationsTest();
    const operations = createSettingsOperations(context);
    await operations.saveAppSettings({ lastOpenProjectId: 'p1' });
    expect((await operations.loadAppSettings()).lastOpenProjectId).toBe('p1');
    await operations.saveAppSettings({ lastOpenProjectId: null });
    expect((await operations.loadAppSettings()).lastOpenProjectId).toBeNull();
  });

  it('projects R5 a patch changes only the fields it names and an empty patch changes nothing', async () => {
    const { context } = await createOperationsTest();
    const operations = createSettingsOperations(context);
    await operations.saveAppSettings({ lastOpenProjectId: 'p1' });
    await operations.saveAppSettings({ enhancer: { provider: 'openai', modelId: 'gpt-5' } });
    await operations.saveAppSettings({});
    expect(await operations.loadAppSettings()).toEqual({ ...DEFAULT_APP_SETTINGS, lastOpenProjectId: 'p1', enhancer: { provider: 'openai', modelId: 'gpt-5' } });
  });

  it('projects R5 one write is a single read-modify-write, so two patches saved at once both land', async () => {
    const { context } = await createOperationsTest();
    const operations = createSettingsOperations(context);
    await Promise.all([operations.saveAppSettings({ lastOpenProjectId: 'p2' }), operations.saveAppSettings({ enhancer: { provider: 'gemini', modelId: 'gemini-3-flash' } })]);
    const settings = await operations.loadAppSettings();
    expect(settings.lastOpenProjectId).toBe('p2');
    expect(settings.enhancer).toEqual({ provider: 'gemini', modelId: 'gemini-3-flash' });
  });

  it('projects R5 a stored value of the wrong type is replaced by its default on the next load and does not block saving', async () => {
    const { context, database } = await createOperationsTest();
    const operations = createSettingsOperations(context);
    await database.run(['settings'], 'readwrite', (tx) => tx.putAt('settings', 'app', { lastOpenProjectId: 42 }));
    expect((await operations.loadAppSettings()).lastOpenProjectId).toBeNull();
    expect(await operations.saveAppSettings({ lastOpenProjectId: 'p3' })).toEqual({ ok: true, value: undefined });
    expect((await operations.loadAppSettings()).lastOpenProjectId).toBe('p3');
  });

  it('projects R5 when the database is closed loading gives the defaults and saving reports a failure', async () => {
    const { context, database } = await createOperationsTest();
    const operations = createSettingsOperations(context);
    database.close();
    expect(await operations.loadAppSettings()).toEqual(DEFAULT_APP_SETTINGS);
    expect((await operations.saveAppSettings({ lastOpenProjectId: 'p1' })).ok).toBe(false);
  });
});

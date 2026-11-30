import type { ProjectStore } from '../ProjectStore';
import { readAppSettings } from '../records/appSettingsRecord';
import type { StoreContext } from './storeContext';

type SettingsMethods = Pick<ProjectStore, 'loadAppSettings' | 'saveAppSettings'>;

export function createSettingsOperations({ database }: StoreContext): SettingsMethods {
  return {
    async loadAppSettings() {
      const stored = await database.run(['settings'], 'readonly', (tx) => tx.get('settings', 'app'));
      return readAppSettings(stored.ok ? stored.value : undefined);
    },

    saveAppSettings: (change) =>
      database.run(['settings'], 'readwrite', async (tx) => {
        const current = readAppSettings(await tx.get('settings', 'app'));
        const patch = typeof change === 'function' ? change(current) : change;
        await tx.putAt('settings', 'app', { ...readAppSettings({ ...current, ...patch }) });
      }),
  };
}

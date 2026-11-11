import { createRouter, type Route as ShellRoute } from '../shell';

export { listHash, projectHash, type AddressKind } from '../shell';

export const SETTINGS_SECTIONS = ['api-keys', 'models', 'viewport', 'shortcuts', 'storage'] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export type Route = ShellRoute<SettingsSection>;

/** The projection app's address scheme: its settings sections, `api-keys` first. */
export const router = createRouter(SETTINGS_SECTIONS);
export const { settingsHash, classifyAddress, parseHash, watchRoute } = router;

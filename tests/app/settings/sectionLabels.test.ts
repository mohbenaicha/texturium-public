import { describe, expect, it } from 'vitest';
import { SETTINGS_SECTIONS } from '../../../src/app/router';
import { SECTION_LABELS } from '../../../src/app/settings/ProjectSettingsView';

describe('settings sections of the projection app', () => {
  it('settings R2 has a label for each of the five sections, in the route order', () => {
    expect(SETTINGS_SECTIONS).toEqual(['api-keys', 'models', 'viewport', 'shortcuts', 'storage']);
    expect(SETTINGS_SECTIONS.map((section) => SECTION_LABELS[section])).toEqual(['API keys', 'Models', 'Viewport', 'Shortcuts', 'Storage']);
  });
});

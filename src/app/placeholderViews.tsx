import type { SettingsSection } from './router';

// Stand-in until the Settings pages (viewport-layout V10) exist.
export function SettingsPlaceholder({ section }: { section: SettingsSection }): React.JSX.Element {
  return (
    <main data-testid="settings-view" data-section={section}>
      <h1>Settings</h1>
    </main>
  );
}

import type { ProjectStore } from '../projects/ProjectStore';
import { NewProjectButton } from './NewProjectButton';
import type { SettingsSection } from './router';

// Stand-ins until the project list (projects P7) and the Settings pages (viewport-layout V10) exist.
export function ProjectListPlaceholder({ store, notice, onDismissNotice }: { store: Pick<ProjectStore, 'createProject'>; notice: string | null; onDismissNotice: () => void }): React.JSX.Element {
  return (
    <main data-testid="list-view">
      {notice !== null && (
        <p role="status">
          {notice} <button type="button" onClick={onDismissNotice}>Dismiss</button>
        </p>
      )}
      <h1>Projects</h1>
      <NewProjectButton store={store} />
    </main>
  );
}

export function SettingsPlaceholder({ section }: { section: SettingsSection }): React.JSX.Element {
  return (
    <main data-testid="settings-view" data-section={section}>
      <h1>Settings</h1>
    </main>
  );
}

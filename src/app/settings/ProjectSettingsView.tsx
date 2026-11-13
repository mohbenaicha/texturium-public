import type { ProjectImportState } from '../../projects/ui/ImportProjectButton';
import { ApiKeysSection, ModelsSection, SettingsView, StorageSection, ViewportSection, type SettingsSectionDef, type SettingsStore } from '../../shell';
import { SETTINGS_SECTIONS, settingsHash, type SettingsSection } from '../router';
import { ProjectShortcutsSection } from './ProjectShortcutsSection';
import { ProjectViewportControls } from './ProjectViewportControls';

export const SECTION_LABELS: Record<SettingsSection, string> = {
  'api-keys': 'API keys',
  models: 'Models',
  viewport: 'Viewport',
  shortcuts: 'Shortcuts',
  storage: 'Storage',
};

const DELETE_ALL_TEXT = 'Every project, with its models, textures, projection sets and thumbnails, is removed from this browser. Settings and the saved API keys stay. This cannot be undone.';
const DESKTOP_DELETE_ALL_TEXT = 'Every project, with its models, textures, projection sets and thumbnails, is removed from the library folder. Settings and the saved API keys stay. This cannot be undone.';

const SECTIONS: SettingsSectionDef<SettingsSection>[] = SETTINGS_SECTIONS.map((id) => ({
  id,
  label: SECTION_LABELS[id],
  render: (context) => {
    switch (id) {
      case 'api-keys':
        return <ApiKeysSection rejectedKeys={context.keyCheck.flags} onKeySaved={context.keyCheck.keySaved} />;
      case 'models':
        return <ModelsSection store={context.store} vault={context.backends.keys} keysLoaded={context.backends.keysLoaded} refresh={context.refresh} />;
      case 'viewport':
        return <ViewportSection store={context.store} renderControls={ProjectViewportControls} />;
      case 'shortcuts':
        return <ProjectShortcutsSection />;
      case 'storage':
        return <StorageSection store={context.store} projectImport={context.projectImport} deleteAllText={context.backends.location === undefined ? DELETE_ALL_TEXT : DESKTOP_DELETE_ALL_TEXT} {...(context.backends.location === undefined ? {} : { location: context.backends.location })} />;
    }
  },
}));

interface ProjectSettingsViewProps {
  store: SettingsStore;
  section: SettingsSection;
  projectImport: ProjectImportState;
}

// Settings R2: the projection app's settings view: the shell's navigation over its five sections.
export function ProjectSettingsView({ store, section, projectImport }: ProjectSettingsViewProps): React.JSX.Element {
  return <SettingsView store={store} sections={SECTIONS} section={section} settingsHash={settingsHash} projectImport={projectImport} />;
}

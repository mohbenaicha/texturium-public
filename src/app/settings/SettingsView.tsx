import type { ProjectStore } from '../../projects/ProjectStore';
import { Button } from '../../ui-kit';
import type { ProjectImportState } from '../../projects/ui/ImportProjectButton';
import { useAppBackends } from '../backends/AppBackendsProvider';
import { SETTINGS_SECTIONS, settingsHash, type SettingsSection } from '../router';
import { ApiKeysSection } from './ApiKeysSection';
import { ModelsSection } from './ModelsSection';
import { findSettingsBackHash, SECTION_LABELS } from './settingsSections';
import { ShortcutsSection } from './ShortcutsSection';
import { StorageSection } from './StorageSection';
import { useKeyCheck, type KeyCheckState } from './useKeyCheck';
import { useModelListRefresh, type ModelListRefreshState } from './useModelListRefresh';
import { ViewportSection } from './ViewportSection';
import './SettingsSections.css';
import './SettingsView.css';

interface SettingsViewProps {
  store: Pick<ProjectStore, 'loadAppSettings' | 'saveAppSettings' | 'loadProject' | 'estimateStorage' | 'requestPersistence' | 'listProjects' | 'deleteProjects'>;
  section: SettingsSection;
  projectImport: ProjectImportState; // the app's single import, shared with the project list (settings R11)
}

interface SectionContentProps {
  section: SettingsSection;
  store: SettingsViewProps['store'];
  projectImport: ProjectImportState;
  keyCheck: KeyCheckState;
  refresh: ModelListRefreshState;
}

function SectionContent({ section, store, projectImport, keyCheck, refresh }: SectionContentProps): React.JSX.Element {
  const backends = useAppBackends();
  if (section === 'api-keys') return <ApiKeysSection rejectedKeys={keyCheck.flags} onKeySaved={keyCheck.keySaved} />;
  if (section === 'models') return <ModelsSection store={store} vault={backends.keys} keysLoaded={backends.keysLoaded} refresh={refresh} />;
  if (section === 'viewport') return <ViewportSection store={store} />;
  if (section === 'shortcuts') return <ShortcutsSection />;
  if (section === 'storage') return <StorageSection store={store} projectImport={projectImport} />;
  return <h2 className="settings-page__title">{SECTION_LABELS[section]}</h2>;
}

// Settings R2: the left navigation, Back, and the section the address names.
export function SettingsView({ store, section, projectImport }: SettingsViewProps): React.JSX.Element {
  const backends = useAppBackends();
  const keyCheck = useKeyCheck(backends.keys, backends.discoverModels); // held here so a flag outlives a change of section
  const refresh = useModelListRefresh(store, backends.keys, backends.discoverModels); // likewise a running Refresh
  const goBack = async (): Promise<void> => {
    window.location.hash = await findSettingsBackHash(store);
  };
  return (
    <main className="settings-view" data-testid="settings-view" data-section={section}>
      <nav className="settings-view__nav" aria-label="Settings sections">
        <div className="settings-view__back">
          <Button onClick={() => void goBack()}>Back</Button>
        </div>
        <h1 className="settings-view__title">Settings</h1>
        <ul className="settings-view__links">
          {SETTINGS_SECTIONS.map((name) => (
            <li key={name}>
              <a href={settingsHash(name)} aria-current={name === section ? 'page' : undefined}>
                {SECTION_LABELS[name]}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <div className="settings-view__scroll">
        <div className="settings-view__content">
          <SectionContent section={section} store={store} projectImport={projectImport} keyCheck={keyCheck} refresh={refresh} />
        </div>
      </div>
    </main>
  );
}

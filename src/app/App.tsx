import { useMemo, useState } from 'react';
import { createProjectListExporter } from './projectListExporter';
import type { ProjectStore } from '../projects/ProjectStore';
import { ImportProjectButton, ImportProjectStatus } from '../projects/ui/ImportProjectButton';
import { Button, Icon } from '../ui-kit';
import { ProjectListView } from '../projects/ui/ProjectListView';
import { NewProjectButton } from './NewProjectButton';
import { ProjectView } from './ProjectView';
import { RouteSwitch, exportEnvironments, useDesktopPickers } from '../shell';
import { projectHash, settingsHash } from './router';
import { ProjectSettingsView } from './settings/ProjectSettingsView';
import type { StartupDecision } from './startup';
import { useAddressWatcher } from './useAddressWatcher';
import { useProjectImport } from './useProjectImport';

const NOTICE_TEXT = { 'project-not-found': 'That project no longer exists.', 'address-unknown': 'That address does not lead anywhere, so here are your projects.' } as const;

interface AppProps {
  store: ProjectStore;
  initial: StartupDecision;
}

// The route it starts on, then whatever the address says.
export function App({ store, initial }: AppProps): React.JSX.Element {
  const { route, notice, dismissNotice } = useAddressWatcher(store, initial);
  const [listVersion, setListVersion] = useState(0); // bumped when an import ends, so the list is read again
  const projectImport = useProjectImport(store, () => setListVersion((version) => version + 1));
  const pickers = useDesktopPickers();
  const exporter = useMemo(() => createProjectListExporter(store, exportEnvironments(pickers)), [store, pickers]);

  return (
    <RouteSwitch
      route={route}
      views={{
        list: (
          <ProjectListView
            key={listVersion}
            store={store}
            onOpen={(id) => {
              window.location.hash = projectHash(id);
            }}
            createActions={(large) => (
              <>
                <NewProjectButton store={store} large={large} />
                <ImportProjectButton state={projectImport} showStatus={false} />
              </>
            )}
            exporter={exporter}
            status={<ImportProjectStatus state={projectImport} />}
            headerActions={
              <Button
                icon={<Icon name="gear" size={26} />}
                title="Settings"
                onClick={() => {
                  window.location.hash = settingsHash('api-keys');
                }}
              >
                Settings
              </Button>
            }
            notice={notice === null ? null : NOTICE_TEXT[notice]}
            onDismissNotice={dismissNotice}
          />
        ),
        project: (id) => <ProjectView key={id} store={store} projectId={id} />,
        settings: (section) => <ProjectSettingsView store={store} section={section} projectImport={projectImport} />,
      }}
    />
  );
}

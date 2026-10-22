import { useEffect, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import { ImportProjectButton } from '../projects/ui/ImportProjectButton';
import { Button } from '../ui-kit';
import { ProjectListView } from '../projects/ui/ProjectListView';
import { NewProjectButton } from './NewProjectButton';
import { ProjectView } from './ProjectView';
import { RouteSwitch } from './RouteSwitch';
import { projectHash, settingsHash, watchRoute } from './router';
import { SettingsView } from './settings/SettingsView';
import type { StartupDecision } from './startup';
import { useProjectImport } from './useProjectImport';

const NOTICE_TEXT = { 'project-not-found': 'That project no longer exists.' } as const;

export interface AppProps {
  store: ProjectStore;
  initial: StartupDecision;
}

// The route it starts on, then whatever the address says.
export function App({ store, initial }: AppProps): React.JSX.Element {
  const [route, setRoute] = useState(initial.route);
  const [notice, setNotice] = useState(initial.notice);
  const [listVersion, setListVersion] = useState(0); // bumped when an import ends, so the list is read again
  const projectImport = useProjectImport(store, () => setListVersion((version) => version + 1));

  useEffect(
    () =>
      watchRoute(window, (next) => {
        setRoute(next);
        setNotice(null);
      }),
    [],
  );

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
            headerActions={
              <>
                <NewProjectButton store={store} />
                <ImportProjectButton state={projectImport} />
                <Button
                  onClick={() => {
                    window.location.hash = settingsHash('api-keys');
                  }}
                >
                  Settings
                </Button>
              </>
            }
            notice={notice === null ? null : NOTICE_TEXT[notice]}
            onDismissNotice={() => setNotice(null)}
          />
        ),
        project: (id) => <ProjectView key={id} store={store} projectId={id} />,
        settings: (section) => <SettingsView store={store} section={section} projectImport={projectImport} />,
      }}
    />
  );
}

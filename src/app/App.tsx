import { useEffect, useState } from 'react';
import type { ProjectStore } from '../projects/ProjectStore';
import { ProjectListPlaceholder, SettingsPlaceholder } from './placeholderViews';
import { ProjectView } from './ProjectView';
import { RouteSwitch } from './RouteSwitch';
import { watchRoute } from './router';
import type { StartupDecision } from './startup';

const NOTICE_TEXT = { 'project-not-found': 'That project no longer exists.' } as const;

export interface AppProps {
  store: ProjectStore;
  initial: StartupDecision;
}

// The route it starts on, then whatever the address says.
export function App({ store, initial }: AppProps): React.JSX.Element {
  const [route, setRoute] = useState(initial.route);
  const [notice, setNotice] = useState(initial.notice);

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
        list: <ProjectListPlaceholder store={store} notice={notice === null ? null : NOTICE_TEXT[notice]} onDismissNotice={() => setNotice(null)} />,
        project: (id) => <ProjectView key={id} store={store} projectId={id} />,
        settings: (section) => <SettingsPlaceholder section={section} />,
      }}
    />
  );
}

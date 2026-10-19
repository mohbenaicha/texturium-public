import type { ReactNode } from 'react';
import type { Route, SettingsSection } from './router';

export interface RouteViews {
  list: ReactNode;
  project: (id: string) => ReactNode;
  settings: (section: SettingsSection) => ReactNode;
}

// Draws the view the route stands for.
export function RouteSwitch({ route, views }: { route: Route; views: RouteViews }): React.JSX.Element {
  switch (route.view) {
    case 'list':
      return <>{views.list}</>;
    case 'project':
      return <>{views.project(route.id)}</>;
    case 'settings':
      return <>{views.settings(route.section)}</>;
  }
}

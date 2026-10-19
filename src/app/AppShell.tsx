import type { ReactNode } from 'react';
import './AppShell.css';

export interface AppShellProps {
  topBar: ReactNode;
  left: ReactNode;
  viewport: ReactNode;
  right: ReactNode;
  status: ReactNode;
}

// The window frame: a top bar, a left panel, the viewport, a right panel and a status bar (specs/app/viewport-layout architecture, Shell).
export function AppShell({ topBar, left, viewport, right, status }: AppShellProps): React.JSX.Element {
  return (
    <div className="app-shell" data-testid="app-shell">
      <div className="app-shell__top" data-testid="shell-top">
        {topBar}
      </div>
      <div className="app-shell__left" data-testid="shell-left">
        {left}
      </div>
      <main className="app-shell__viewport" data-testid="shell-viewport">
        {viewport}
      </main>
      <div className="app-shell__right" data-testid="shell-right">
        {right}
      </div>
      <div className="app-shell__status" data-testid="shell-status">
        {status}
      </div>
    </div>
  );
}

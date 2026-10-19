import { createRoot } from 'react-dom/client';
import { openBrowserProjectStore } from '../projects/createBrowserProjectStore';
import type { ProjectStore } from '../projects/ProjectStore';
import type { StoreResult } from '../projects/storeError';
import { App } from './App';
import { decideStartup } from './startup';
import '../ui-kit';

export interface StartDeps {
  openStore?: () => Promise<StoreResult<ProjectStore>>;
}

/** Opens the store, lands per the address and the last-open project (projects R5, R6), and draws the app. Returns a function that removes it. */
export async function startApp(root: HTMLElement, deps: StartDeps = {}): Promise<() => void> {
  const reactRoot = createRoot(root);
  const opened = await (deps.openStore ?? openBrowserProjectStore)();
  if (!opened.ok) {
    reactRoot.render(<p role="alert">{opened.error.message}</p>);
    return () => reactRoot.unmount();
  }
  const decision = await decideStartup(window.location.hash, opened.value);
  if (decision.replaceHash !== null) window.history.replaceState(null, '', decision.replaceHash);
  reactRoot.render(<App store={opened.value} initial={decision} />);
  return () => reactRoot.unmount();
}

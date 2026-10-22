import { createRoot } from 'react-dom/client';
import { openBrowserProjectStore } from '../projects/createBrowserProjectStore';
import type { ProjectStore } from '../projects/ProjectStore';
import type { StoreResult } from '../projects/storeError';
import { App } from './App';
import type { AppBackends } from './backends/appBackends';
import { AppBackendsProvider } from './backends/AppBackendsProvider';
import { createBrowserBackends } from './backends/createBrowserBackends';
import { decideStartup } from './startup';
import '../ui-kit';

const MAX_RETRIES = 3;

export interface StartDeps {
  openStore?: () => Promise<StoreResult<ProjectStore>>;
  backends?: AppBackends;
}

/** Opens the store, lands per the address and the last-open project (projects R5, R6), and draws the app. Returns a function that removes it. */
export async function startApp(root: HTMLElement, deps: StartDeps = {}): Promise<() => void> {
  const reactRoot = createRoot(root);
  const opened = await (deps.openStore ?? openBrowserProjectStore)();
  if (!opened.ok) {
    reactRoot.render(<p role="alert">{opened.error.message}</p>);
    return () => reactRoot.unmount();
  }
  let hash = window.location.hash;
  let decision = await decideStartup(hash, opened.value);
  for (let retries = 0; window.location.hash !== hash && retries < MAX_RETRIES; retries += 1) {
    // the address changed while the decision was being read: decide again for the one that is there now
    hash = window.location.hash;
    decision = await decideStartup(hash, opened.value);
  }
  if (decision.replaceHash !== null) window.history.replaceState(null, '', decision.replaceHash);
  reactRoot.render(
    <AppBackendsProvider backends={deps.backends ?? createBrowserBackends()}>
      <App store={opened.value} initial={decision} />
    </AppBackendsProvider>,
  );
  return () => reactRoot.unmount();
}

import { createRoot } from 'react-dom/client';
import { openBrowserProjectStore } from '../projects/createBrowserProjectStore';
import type { ProjectStore } from '../projects/ProjectStore';
import type { StoreResult } from '../projects/storeError';
import { App } from './App';
import { AppBackendsProvider, BrandMark, createBrowserBackends, detectDesktop, type AppBackends } from '../shell';
import { texturiumLogoUrl } from '../brand';
import { decideStartup } from './startup';
import '../ui-kit';

const MAX_RETRIES = 3;

interface StartDeps {
  openStore?: () => Promise<StoreResult<ProjectStore>>;
  backends?: AppBackends;
}

/**
 * Storage-backends R1: the one place the backend is chosen. In the desktop window (Tauri's bridge present) the desktop module is loaded by a dynamic
 * import; anywhere else the browser store and backends are used and no desktop code is fetched. A test that passes `openStore` always gets the browser path.
 */
async function openStorage(deps: StartDeps): Promise<StoreResult<{ store: ProjectStore; backends: AppBackends }>> {
  if (deps.openStore === undefined && detectDesktop()) {
    const { openDesktopProjectApp } = await import('./desktop/openDesktopProjectApp');
    const desktop = await openDesktopProjectApp();
    return desktop.ok ? { ok: true, value: { store: desktop.value.store, backends: deps.backends ?? desktop.value.backends } } : desktop;
  }
  const opened = await (deps.openStore ?? openBrowserProjectStore)();
  return opened.ok ? { ok: true, value: { store: opened.value, backends: deps.backends ?? createBrowserBackends() } } : opened;
}

/** Opens the store, lands per the address and the last-open project (projects R5, R6), and draws the app. Returns a function that removes it. */
export async function startApp(root: HTMLElement, deps: StartDeps = {}): Promise<() => void> {
  const reactRoot = createRoot(root);
  const opened = await openStorage(deps);
  if (!opened.ok) {
    reactRoot.render(<p role="alert">{opened.error.message}</p>);
    return () => reactRoot.unmount();
  }
  const { store, backends } = opened.value;
  let hash = window.location.hash;
  let decision = await decideStartup(hash, store);
  for (let retries = 0; window.location.hash !== hash && retries < MAX_RETRIES; retries += 1) {
    // the address changed while the decision was being read: decide again for the one that is there now
    hash = window.location.hash;
    decision = await decideStartup(hash, store);
  }
  if (decision.replaceHash !== null) window.history.replaceState(null, '', decision.replaceHash);
  reactRoot.render(
    <AppBackendsProvider backends={backends}>
      <App store={store} initial={decision} />
      <BrandMark src={texturiumLogoUrl} />
    </AppBackendsProvider>,
  );
  return () => reactRoot.unmount();
}

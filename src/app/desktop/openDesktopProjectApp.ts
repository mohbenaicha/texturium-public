import { createBrowserProjectStore } from '../../projects/createBrowserProjectStore';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { StoreResult } from '../../projects/storeError';
import { createDesktopBackends, type AppBackends } from '../../shell';
import { openDesktopParts, storeFailureFromLibraryOpen, type DesktopOptions } from '../../storage-desktop';
import { createDesktopProjectsDatabase } from '../../storage-desktop/createDesktopProjectsDatabase';

export interface DesktopProjectApp {
  store: ProjectStore;
  backends: AppBackends;
}

/**
 * Storage-backends R1, R4: the projection app on the desktop backend. The same project store as in the browser, over the SQLite library and its files;
 * the key vault is in the app's data folder. A library that cannot be opened comes back as the store error the entry draws.
 */
export async function openDesktopProjectApp(options: DesktopOptions = {}): Promise<StoreResult<DesktopProjectApp>> {
  try {
    const parts = await openDesktopParts(options);
    const store = createBrowserProjectStore({ database: createDesktopProjectsDatabase(parts.engine), blobs: parts.blobs, storage: parts.storage });
    return { ok: true, value: { store, backends: createDesktopBackends(parts) } };
  } catch (error) {
    return storeFailureFromLibraryOpen(error);
  }
}

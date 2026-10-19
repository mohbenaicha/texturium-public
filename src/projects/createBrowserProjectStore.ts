import { createProjectOperations } from './operations/projectOperations';
import { createRestoreOperations } from './operations/restoreOperations';
import { createSetOperations } from './operations/setOperations';
import { createSettingsOperations } from './operations/settingsOperations';
import type { StoreContext } from './operations/storeContext';
import type { ProjectStore } from './ProjectStore';
import { createOpfsBlobStore, openOpfsRoot } from './storage/opfsBlobStore';
import { openProjectsDatabase } from './storage/indexedDbRecords';
import { storeFailure, type StoreResult } from './storeError';

export interface ProjectStoreParts {
  database: StoreContext['database'];
  blobs: StoreContext['blobs'];
  newId?: StoreContext['newId'];
  now?: StoreContext['now'];
}

// The project store over any database and blob store; tests pass fakes and fixed ids and clocks.
export function createBrowserProjectStore(parts: ProjectStoreParts): ProjectStore {
  const context: StoreContext = { database: parts.database, blobs: parts.blobs, newId: parts.newId ?? (() => crypto.randomUUID()), now: parts.now ?? (() => new Date()) };
  return { ...createProjectOperations(context), ...createSetOperations(context), ...createRestoreOperations(context), ...createSettingsOperations(context) };
}

// The real store: IndexedDB for records, OPFS for files.
export async function openBrowserProjectStore(): Promise<StoreResult<ProjectStore>> {
  const database = await openProjectsDatabase(typeof indexedDB === 'undefined' ? undefined : indexedDB);
  if (!database.ok) return database;
  try {
    const blobs = createOpfsBlobStore(await openOpfsRoot());
    return { ok: true, value: createBrowserProjectStore({ database: database.value, blobs }) };
  } catch {
    database.value.close();
    return storeFailure('storage-unavailable', 'This browser cannot keep project files.');
  }
}

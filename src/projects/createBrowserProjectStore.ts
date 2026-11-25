import { createMasksOperations } from './operations/masksOperations';
import { createNormalRecipeOperations } from './operations/normalRecipeOperations';
import { createPictureOperations } from './operations/pictureOperations';
import { createProjectOperations } from './operations/projectOperations';
import { createRestoreOperations } from './operations/restoreOperations';
import { createSetOperations } from './operations/setOperations';
import { createSettingsOperations } from './operations/settingsOperations';
import type { StoreContext } from './operations/storeContext';
import type { ProjectStore } from './ProjectStore';
import { createOpfsBlobStore, openOpfsRoot } from './storage/opfsBlobStore';
import { openProjectsDatabase } from './storage/indexedDbRecords';
import { createStorageOperations, type StorageManagerLike } from './storage/storageHealth';
import { storeFailure, type StoreResult } from './storeError';

interface ProjectStoreParts {
  database: StoreContext['database'];
  blobs: StoreContext['blobs'];
  newId?: StoreContext['newId'];
  now?: StoreContext['now'];
  storage?: StorageManagerLike; // the browser's storage manager by default
}

// The project store over any database and blob store; tests pass fakes and fixed ids and clocks.
export function createBrowserProjectStore(parts: ProjectStoreParts): ProjectStore {
  const context: StoreContext = { database: parts.database, blobs: parts.blobs, newId: parts.newId ?? (() => crypto.randomUUID()), now: parts.now ?? (() => new Date()) };
  const storage = parts.storage ?? (typeof navigator === 'undefined' ? undefined : navigator.storage);
  return { ...createProjectOperations(context), ...createSetOperations(context), ...createPictureOperations(context), ...createMasksOperations(context), ...createNormalRecipeOperations(context), ...createRestoreOperations(context), ...createSettingsOperations(context), ...createStorageOperations(storage) };
}

// The real store: IndexedDB for records, OPFS for files.
export async function openBrowserProjectStore(appId?: string): Promise<StoreResult<ProjectStore>> {
  const database = await openProjectsDatabase(typeof indexedDB === 'undefined' ? undefined : indexedDB, appId);
  if (!database.ok) return database;
  try {
    const blobs = createOpfsBlobStore(await openOpfsRoot(appId));
    return { ok: true, value: createBrowserProjectStore({ database: database.value, blobs }) };
  } catch {
    database.value.close();
    return storeFailure('storage-unavailable', 'This browser cannot keep project files.');
  }
}

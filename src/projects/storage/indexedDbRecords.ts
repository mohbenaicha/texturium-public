import type { BrushTileRecord } from '../../projection/engine/session/sessionTypes';
import type { ProjectRecord } from '../records/projectRecords';
import { storeFailure, type StoreError, type StoreResult } from '../storeError';

export const DATABASE_NAME = 'projects';
export const DATABASE_VERSION = 1;

/** A brush tile as stored: the engine's tile plus the set it belongs to. */
export type StoredBrushTile = BrushTileRecord & { setId: string };
/** The parts of a stored set record the database itself relies on; P3 types the rest. */
export type StoredSetRecord = { id: string; projectId: string } & Record<string, unknown>;
/** The one stored settings record; P6 types its fields. */
export type StoredAppSettings = Record<string, unknown>;

interface StoreShapes {
  projects: { key: string; value: ProjectRecord };
  sets: { key: string; value: StoredSetRecord };
  brushTiles: { key: [string, number, number, number]; value: StoredBrushTile };
  thumbnails: { key: string; value: Blob };
  settings: { key: 'app'; value: StoredAppSettings };
}
export type StoreName = keyof StoreShapes;
/** Stores whose records carry their own key. */
type KeyedInRecord = 'projects' | 'sets' | 'brushTiles';
/** Stores that hold bare values under a key given separately. */
type KeyedApart = 'thumbnails' | 'settings';

/** Typed reads and writes inside one IndexedDB transaction; await each call before making the next. */
export interface RecordTransaction {
  get<S extends StoreName>(store: S, key: StoreShapes[S]['key']): Promise<StoreShapes[S]['value'] | undefined>;
  put<S extends KeyedInRecord>(store: S, value: StoreShapes[S]['value']): Promise<void>;
  putAt<S extends KeyedApart>(store: S, key: StoreShapes[S]['key'], value: StoreShapes[S]['value']): Promise<void>;
  remove<S extends StoreName>(store: S, key: StoreShapes[S]['key']): Promise<void>;
  listProjectsNewestFirst(): Promise<ProjectRecord[]>;
  listSetsOfProject(projectId: string): Promise<StoredSetRecord[]>;
  listTilesOfSet(setId: string): Promise<StoredBrushTile[]>;
  removeTilesOfSet(setId: string): Promise<void>;
}

export interface ProjectsDatabase {
  /**
   * Runs the work in one transaction: all its writes are kept, or none are. Failures come back as values.
   * The work must await only the transaction's own calls: awaiting anything else lets the browser commit early, which cannot be undone
   * (a failure after that is reported as an interrupted save).
   */
  run<T>(stores: StoreName[], mode: 'readonly' | 'readwrite', work: (tx: RecordTransaction) => Promise<T>): Promise<StoreResult<T>>;
  close(): void;
}

/** Thrown inside `run` work to stop with a specific store error; the transaction is undone and the error is returned. */
export class StoreAbort extends Error {
  constructor(readonly storeError: StoreError) {
    super(storeError.message);
  }
}

function failureFrom(error: unknown): { ok: false; error: StoreError } {
  if (error instanceof StoreAbort) return { ok: false, error: error.storeError };
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'QuotaExceededError') return storeFailure('quota-exceeded', 'There is no room left to save. Free up space or export your projects.');
  if (name === 'AbortError') return storeFailure('aborted', 'The save was cancelled.');
  return storeFailure('storage-unavailable', 'The browser would not read or save your projects.');
}

const settle = <T>(request: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

const tilesOf = (setId: string): IDBKeyRange => IDBKeyRange.bound([setId], [setId, []]); // arrays sort after numbers, so this spans every [setId, ...]

function wrapTransaction(tx: IDBTransaction): RecordTransaction {
  return {
    get: (store, key) => settle(tx.objectStore(store).get(key)),
    put: async (store, value) => void (await settle(tx.objectStore(store).put(value))),
    putAt: async (store, key, value) => void (await settle(tx.objectStore(store).put(value, key))),
    remove: async (store, key) => void (await settle(tx.objectStore(store).delete(key))),
    listProjectsNewestFirst: async () => (await settle(tx.objectStore('projects').index('updatedAt').getAll())).reverse(),
    listSetsOfProject: (projectId) => settle(tx.objectStore('sets').index('projectId').getAll(projectId)),
    listTilesOfSet: (setId) => settle(tx.objectStore('brushTiles').getAll(tilesOf(setId))),
    removeTilesOfSet: async (setId) => void (await settle(tx.objectStore('brushTiles').delete(tilesOf(setId)))),
  };
}

function createStores(db: IDBDatabase): void {
  db.createObjectStore('projects', { keyPath: 'id' }).createIndex('updatedAt', 'updatedAt');
  db.createObjectStore('sets', { keyPath: 'id' }).createIndex('projectId', 'projectId');
  db.createObjectStore('brushTiles', { keyPath: ['setId', 'layerIndex', 'tx', 'ty'] });
  db.createObjectStore('thumbnails');
  db.createObjectStore('settings');
}

function openDatabase(factory: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => createStores(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Opens (creating on first use) the `projects` database. Pass `undefined` when the browser has no IndexedDB. */
export async function openProjectsDatabase(factory: IDBFactory | undefined): Promise<StoreResult<ProjectsDatabase>> {
  if (!factory) return storeFailure('storage-unavailable', 'This browser cannot store projects.');
  let db: IDBDatabase;
  try {
    db = await openDatabase(factory);
  } catch (error) {
    return failureFrom(error);
  }
  db.onversionchange = () => db.close();

  return {
    ok: true,
    value: {
      close: () => db.close(),
      async run(stores, mode, work) {
        try {
          const tx = db.transaction(stores, mode);
          const finished = new Promise<void>((resolve, reject) => {
            tx.oncomplete = () => resolve();
            tx.onabort = () => reject(tx.error ?? new DOMException('The save was cancelled.', 'AbortError'));
          });
          finished.catch(() => undefined); // handled below; keeps an early abort from counting as unhandled
          let value: Awaited<ReturnType<typeof work>>;
          try {
            value = await work(wrapTransaction(tx));
          } catch (error) {
            try {
              tx.abort();
            } catch {
              // already finished or aborted
            }
            const committed = await finished.then(() => true, () => false);
            if (committed) return storeFailure('storage-unavailable', 'The save stopped part-way and some of it was kept.'); // the work awaited something other than the database, so the browser committed early
            throw error;
          }
          await finished;
          return { ok: true, value };
        } catch (error) {
          return failureFrom(error);
        }
      },
    },
  };
}

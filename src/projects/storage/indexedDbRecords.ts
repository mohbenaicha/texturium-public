import { projectStoreNames } from '../../appId';
import type { BrushTileRecord } from '../../projection/engine/session/sessionTypes';
import type { ProjectRecord } from '../records/projectRecords';
import type { StoreResult } from '../storeError';
import { openRecordDatabase, runRecordTransaction, settle } from './recordTransactions';

const DATABASE_VERSION =1;

/** A brush tile as stored: the engine's tile plus the set it belongs to. */
export type StoredBrushTile = BrushTileRecord & { setId: string };
/** The parts of a stored set record the database itself relies on; P3 types the rest. */
export type StoredSetRecord = { id: string; projectId: string } & Record<string, unknown>;
/** The one stored settings record; P6 types its fields. */
type StoredAppSettings =Record<string, unknown>;

interface StoreShapes {
  projects: { key: string; value: ProjectRecord };
  sets: { key: string; value: StoredSetRecord };
  brushTiles: { key: [string, number, number, number]; value: StoredBrushTile };
  thumbnails: { key: string; value: Blob };
  settings: { key: 'app'; value: StoredAppSettings };
}
export type StoreName =keyof StoreShapes;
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

/** Opens (creating on first use) the projects database, named for `appId` when one is given. Pass `undefined` as the factory when the browser has no IndexedDB. A bad appId throws before anything is opened. */
export async function openProjectsDatabase(factory: IDBFactory | undefined, appId?: string): Promise<StoreResult<ProjectsDatabase>> {
  const opened = await openRecordDatabase(factory, projectStoreNames(appId).database, DATABASE_VERSION, createStores);
  if (!opened.ok) return opened;
  const db = opened.value;
  return { ok: true, value: { close: () => db.close(), run: (stores, mode, work) => runRecordTransaction(db, stores, mode, wrapTransaction, work) } };
}

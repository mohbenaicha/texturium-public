// Imported by path, not through the projects barrel or this folder's barrel: these are the projection app's own record shapes, and the material app must not reach them.
import type { ProjectsDatabase, RecordTransaction, StoredBrushTile, StoredSetRecord } from '../projects/storage/indexedDbRecords';
import type { ProjectRecord } from '../projects/records/projectRecords';
import type { DesktopRecordEngine, EngineTransaction } from './DesktopRecordEngine';
import { bytesToThumbnail, decodeJsonOr, decodeTile, encodeJsonRecord, encodeTile, parseTileKey, thumbnailToBytes, tileKey } from './recordCodecs';

type TileKey = [string, number, number, number];

const asProject = (key: string, bytes: Uint8Array): ProjectRecord => decodeJsonOr(bytes, () => ({ id: key })) as ProjectRecord;
const asSet = (key: string, parent: string | undefined, bytes: Uint8Array): StoredSetRecord =>
  decodeJsonOr(bytes, () => ({ id: key, projectId: parent ?? '' })) as StoredSetRecord;
const asTile = (key: string, bytes: Uint8Array): StoredBrushTile => {
  const [setId, layerIndex, tx, ty] = parseTileKey(key);
  return { setId, layerIndex, tx, ty, size: 64, halfFloats: decodeTile(bytes) };
};

const compareTiles = (a: StoredBrushTile, b: StoredBrushTile): number => a.layerIndex - b.layerIndex || a.tx - b.tx || a.ty - b.ty;

function wrapTransaction(tx: EngineTransaction): RecordTransaction {
  const transaction = {
    async get(store: string, key: string | TileKey) {
      switch (store) {
        case 'projects': {
          const bytes = await tx.get('projects', key as string);
          return bytes === null ? undefined : asProject(key as string, bytes);
        }
        case 'sets': {
          const bytes = await tx.get('sets', key as string);
          return bytes === null ? undefined : asSet(key as string, undefined, bytes);
        }
        case 'brushTiles': {
          const name = tileKey(key as TileKey);
          const bytes = await tx.get('brushTiles', name);
          return bytes === null ? undefined : asTile(name, bytes);
        }
        case 'thumbnails': {
          const bytes = await tx.get('thumbnails', key as string);
          return bytes === null ? undefined : bytesToThumbnail(bytes);
        }
        default: {
          const bytes = await tx.get('settings', key as string);
          return bytes === null ? undefined : decodeJsonOr(bytes, () => ({}));
        }
      }
    },
    async put(store: string, value: ProjectRecord | StoredSetRecord | StoredBrushTile) {
      if (store === 'projects') {
        const record = value as ProjectRecord;
        const updatedAt = (record as unknown as { updatedAt?: unknown }).updatedAt;
        await tx.put('projects', record.id, encodeJsonRecord(record), { sort: typeof updatedAt === 'string' ? updatedAt : '' });
      } else if (store === 'sets') {
        const record = value as StoredSetRecord;
        await tx.put('sets', record.id, encodeJsonRecord(record), { parent: record.projectId });
      } else {
        const tile = value as StoredBrushTile;
        await tx.put('brushTiles', tileKey([tile.setId, tile.layerIndex, tile.tx, tile.ty]), encodeTile(tile.halfFloats), { parent: tile.setId });
      }
    },
    async putAt(store: string, key: string, value: Blob | Record<string, unknown>) {
      await tx.put(store, key, store === 'thumbnails' ? await thumbnailToBytes(value as Blob) : encodeJsonRecord(value));
    },
    async remove(store: string, key: string | TileKey) {
      await tx.remove(store, store === 'brushTiles' ? tileKey(key as TileKey) : (key as string));
    },
    async listProjectsNewestFirst() {
      return (await tx.list('projects', { by: 'sortDescending' })).map((entry) => asProject(entry.key, entry.value));
    },
    async listSetsOfProject(projectId: string) {
      return (await tx.list('sets', { by: 'parent', parent: projectId })).map((entry) => asSet(entry.key, entry.parent ?? projectId, entry.value));
    },
    async listTilesOfSet(setId: string) {
      return (await tx.list('brushTiles', { by: 'parent', parent: setId })).map((entry) => asTile(entry.key, entry.value)).sort(compareTiles);
    },
    async removeTilesOfSet(setId: string) {
      await tx.removeByParent('brushTiles', setId);
    },
  };
  return transaction as unknown as RecordTransaction;
}

/** Storage-backends R5: the projection app's database on the desktop record store; a drop-in for the IndexedDB one. */
export function createDesktopProjectsDatabase(engine: DesktopRecordEngine): ProjectsDatabase {
  return {
    close: () => undefined,
    run: (_stores, mode, work) => engine.run(mode, (tx) => work(wrapTransaction(tx))),
  };
}

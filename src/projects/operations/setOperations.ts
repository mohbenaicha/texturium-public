import type { BrushTileRecord } from '../../projection/engine';
import type { ProjectStore } from '../ProjectStore';
import { bakeBlobKey, setBlobPrefix } from '../records/blobKeys';
import { CURRENT_SCHEMA_VERSION, type TextureRecord } from '../records/projectRecords';
import { migrateSavedSetRecord } from '../records/savedSetRecord';
import { StoreAbort, type RecordTransaction } from '../storage/indexedDbRecords';
import { storeFailure } from '../storeError';
import { abortNotFound, readProjectOrAbort, storeSucceeded, timestampOf, touchProject, valueOrAbort, type StoreContext } from './storeContext';

type SetMethods = Pick<ProjectStore, 'saveSet' | 'loadSet' | 'deleteSet' | 'saveBrushTiles' | 'loadBrushTiles' | 'markSetsNeedRebake' | 'saveBake' | 'clearBakes'>;

const TILE_SIZE = 64;
const LAYER_COUNT = 6;
const HALF_FLOAT_ONE = 0x3c00;

const isNeutralTile = (tile: BrushTileRecord): boolean => tile.halfFloats.every((value) => value === HALF_FLOAT_ONE);

function isValidTile(tile: BrushTileRecord): boolean {
  return (
    tile.size === TILE_SIZE &&
    tile.halfFloats instanceof Uint16Array &&
    tile.halfFloats.length === TILE_SIZE * TILE_SIZE &&
    Number.isInteger(tile.layerIndex) &&
    tile.layerIndex >= 0 &&
    tile.layerIndex < LAYER_COUNT &&
    Number.isInteger(tile.tx) &&
    tile.tx >= 0 &&
    Number.isInteger(tile.ty) &&
    tile.ty >= 0
  );
}

/** The raw stored set, or a stop with not-found. */
async function readRawSetOrAbort(tx: RecordTransaction, setId: string) {
  const raw = await tx.get('sets', setId);
  return raw === undefined ? abortNotFound('projection set') : raw;
}

export function createSetOperations(context: StoreContext): SetMethods {
  const { database, blobs } = context;

  async function removeBlobsUnder(projectId: string, prefix: string) {
    for (const key of await blobs.list(projectId, prefix)) {
      const removed = await blobs.delete(projectId, key);
      if (!removed.ok) return removed;
    }
    return storeSucceeded;
  }

  return {
    saveSet: (projectId, set) =>
      database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        const project = await readProjectOrAbort(tx, projectId);
        const existing = await tx.get('sets', set.id);
        if (existing && existing.projectId !== projectId) throw new StoreAbort(storeFailure('corrupt', 'That projection set belongs to another project.').error);
        await tx.put('sets', { ...set, schemaVersion: CURRENT_SCHEMA_VERSION, projectId });
        await tx.put('projects', { ...project, setIds: project.setIds.includes(set.id) ? project.setIds : [...project.setIds, set.id], updatedAt: timestampOf(context) });
      }),

    loadSet: (setId) =>
      database.run(['sets'], 'readonly', async (tx) => {
        const raw = await readRawSetOrAbort(tx, setId);
        return valueOrAbort(migrateSavedSetRecord(raw));
      }),

    async deleteSet(setId) {
      const found = await database.run(['sets'], 'readonly', (tx) => tx.get('sets', setId));
      if (!found.ok) return found;
      if (found.value === undefined) return storeSucceeded;
      const projectId = found.value.projectId;
      const removedBlobs = await removeBlobsUnder(projectId, setBlobPrefix(setId)); // before the records, so a failure leaves the set whole
      if (!removedBlobs.ok) return removedBlobs;
      return database.run(['projects', 'sets', 'brushTiles'], 'readwrite', async (tx) => {
        await tx.removeTilesOfSet(setId);
        await tx.remove('sets', setId);
        await touchProject(tx, context, projectId, (project) => {
          const next = {
            ...project,
            setIds: project.setIds.filter((id) => id !== setId),
            textures: project.textures.filter((texture) => !(texture.source === 'baked' && texture.setId === setId)),
          };
          if (next.activeSetId === setId) delete next.activeSetId;
          return next;
        });
      });
    },

    async saveBrushTiles(setId, tiles) {
      if (!tiles.every(isValidTile)) return storeFailure('corrupt', 'A brush tile has the wrong size, layer or position.');
      return database.run(['projects', 'sets', 'brushTiles'], 'readwrite', async (tx) => {
        const set = await readRawSetOrAbort(tx, setId);
        for (const tile of tiles) {
          if (isNeutralTile(tile)) await tx.remove('brushTiles', [setId, tile.layerIndex, tile.tx, tile.ty]);
          else await tx.put('brushTiles', { setId, layerIndex: tile.layerIndex, tx: tile.tx, ty: tile.ty, size: tile.size, halfFloats: tile.halfFloats });
        }
        await touchProject(tx, context, set.projectId);
      });
    },

    loadBrushTiles: (setId) =>
      database.run(['brushTiles'], 'readonly', async (tx) =>
        (await tx.listTilesOfSet(setId)).map((tile): BrushTileRecord => ({ layerIndex: tile.layerIndex, tx: tile.tx, ty: tile.ty, size: tile.size, halfFloats: tile.halfFloats })),
      ),

    markSetsNeedRebake: (projectId) =>
      database.run(['sets'], 'readwrite', async (tx) => {
        for (const set of await tx.listSetsOfProject(projectId)) await tx.put('sets', { ...set, status: 'needs-rebake' });
      }),

    async saveBake(setId, png, sizePx) {
      const found = await database.run(['sets'], 'readonly', (tx) => readRawSetOrAbort(tx, setId));
      if (!found.ok) return found;
      const projectId = found.value.projectId;
      const blobKey = bakeBlobKey(setId);
      const written = await blobs.put(projectId, blobKey, png);
      if (!written.ok) return written;
      const texture: TextureRecord = { materialName: '', channel: 'albedo', blobKey, width: sizePx, height: sizePx, colorSpace: 'srgb', source: 'baked', setId };
      return database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        const set = await readRawSetOrAbort(tx, setId);
        await tx.put('sets', { ...set, status: 'ready', baked: { textureKey: blobKey, sizePx, at: timestampOf(context) } });
        await touchProject(tx, context, projectId, (project) => ({
          ...project,
          textures: [...project.textures.filter((existing) => !(existing.source === 'baked' && existing.setId === setId)), texture],
        }));
        return texture;
      });
    },

    async clearBakes(projectId) {
      const found = await database.run(['projects', 'sets'], 'readonly', async (tx) => {
        await readProjectOrAbort(tx, projectId);
        return tx.listSetsOfProject(projectId);
      });
      if (!found.ok) return found;
      for (const set of found.value) {
        const removed = await blobs.delete(projectId, bakeBlobKey(set.id));
        if (!removed.ok) return removed;
      }
      return database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        for (const set of await tx.listSetsOfProject(projectId)) {
          const next = { ...set };
          delete next['baked'];
          await tx.put('sets', next);
        }
        await touchProject(tx, context, projectId, (project) => ({ ...project, textures: project.textures.filter((texture) => texture.source !== 'baked') }));
      });
    },
  };
}

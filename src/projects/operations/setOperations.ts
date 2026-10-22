import type { BrushTileRecord } from '../../projection/engine';
import type { ProjectStore } from '../ProjectStore';
import { bakeBlobKey, isPlainSetId, setBlobPrefix } from '../records/blobKeys';
import { CURRENT_SCHEMA_VERSION, type TextureRecord } from '../records/projectRecords';
import { migrateSavedSetRecord } from '../records/savedSetRecord';
import { StoreAbort, type RecordTransaction, type StoredSetRecord } from '../storage/indexedDbRecords';
import { storeFailure, type StoreResult } from '../storeError';
import { abortNotFound, readProjectOrAbort, storeSucceeded, timestampOf, touchProject, valueOrAbort, type StoreContext } from './storeContext';

type SetMethods = Pick<ProjectStore, 'saveSet' | 'loadSet' | 'deleteSet' | 'saveLayerValues' | 'saveBrushTiles' | 'loadBrushTiles' | 'markSetsNeedRebake' | 'saveBake' | 'clearBakes'>;

const TILE_SIZE = 64;
const LAYER_COUNT = 6;
const HALF_FLOAT_ONE = 0x3c00;

export const isNeutralTile = (tile: BrushTileRecord): boolean => tile.halfFloats.every((value) => value === HALF_FLOAT_ONE);

export function isValidTile(tile: BrushTileRecord): boolean {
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

/** The file key a stored set's bake points at, if it has one. */
function bakedKeyOf(set: StoredSetRecord): string | undefined {
  const baked = set['baked'];
  const key = typeof baked === 'object' && baked !== null ? (baked as Record<string, unknown>)['textureKey'] : undefined;
  return typeof key === 'string' ? key : undefined;
}

/** The raw stored set, or a stop with not-found. */
async function readRawSetOrAbort(tx: RecordTransaction, setId: string) {
  const raw = await tx.get('sets', setId);
  return raw === undefined ? abortNotFound('projection set') : raw;
}

export function createSetOperations(context: StoreContext): SetMethods {
  const { database, blobs } = context;

  async function removeBlobsUnder(projectId: string, prefix: string) {
    let keys: string[];
    try {
      keys = await blobs.list(projectId, prefix);
    } catch {
      return storeFailure('storage-unavailable', 'The browser would not list this project\'s files.');
    }
    for (const key of keys) {
      const removed = await blobs.delete(projectId, key);
      if (!removed.ok) return removed;
    }
    return storeSucceeded;
  }

  return {
    async saveSet(projectId, set) {
      if (!isPlainSetId(set.id)) return storeFailure('corrupt', 'A projection set id may only use letters, digits, ".", "_" and "-".');
      return database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        const project = await readProjectOrAbort(tx, projectId);
        const existing = await tx.get('sets', set.id);
        if (existing && existing.projectId !== projectId) throw new StoreAbort(storeFailure('corrupt', 'That projection set belongs to another project.').error);
        await tx.put('sets', { ...set, schemaVersion: CURRENT_SCHEMA_VERSION, projectId });
        await tx.put('projects', { ...project, setIds: project.setIds.includes(set.id) ? project.setIds : [...project.setIds, set.id], updatedAt: timestampOf(context) });
      });
    },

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

    async saveLayerValues(setId, layerValues) {
      const sixInRange = layerValues.v.length === LAYER_COUNT && layerValues.v.every((value) => Number.isFinite(value) && value >= 0 && value <= 1);
      if (!sixInRange) return storeFailure('corrupt', 'Layer values must be six numbers from 0 to 1.');
      return database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        const set = await readRawSetOrAbort(tx, setId);
        await tx.put('sets', { ...set, layerValues: { v: [...layerValues.v] } });
        await touchProject(tx, context, set.projectId);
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
      database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        for (const set of await tx.listSetsOfProject(projectId)) await tx.put('sets', { ...set, status: 'needs-rebake' });
        await touchProject(tx, context, projectId);
      }),

    // The new file goes under a fresh key; the records switch to it in one transaction; only then is the old file deleted.
    async saveBake(setId, png, sizePx) {
      const found = await database.run(['sets'], 'readonly', (tx) => readRawSetOrAbort(tx, setId));
      if (!found.ok) return found;
      const projectId = found.value.projectId;
      const blobKey = bakeBlobKey(setId, context.newId());
      const written = await blobs.put(projectId, blobKey, png);
      if (!written.ok) return written;
      const texture: TextureRecord = { materialName: '', channel: 'albedo', blobKey, width: sizePx, height: sizePx, colorSpace: 'srgb', source: 'baked', setId };
      const committed = await database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        const set = await readRawSetOrAbort(tx, setId);
        await tx.put('sets', { ...set, status: 'ready', baked: { textureKey: blobKey, sizePx, at: timestampOf(context) } });
        await touchProject(tx, context, projectId, (project) => ({
          ...project,
          textures: [...project.textures.filter((existing) => !(existing.source === 'baked' && existing.setId === setId)), texture],
        }));
        return bakedKeyOf(set);
      });
      if (!committed.ok) {
        await blobs.delete(projectId, blobKey); // nothing points at the new file
        return committed;
      }
      if (committed.value !== undefined && committed.value !== blobKey) await blobs.delete(projectId, committed.value); // a leftover old file only wastes space
      return { ok: true, value: texture };
    },

    // The records go first, so they never point at a file that is already deleted; the files the sets pointed at are deleted after.
    async clearBakes(projectId) {
      const cleared = await database.run(['projects', 'sets'], 'readwrite', async (tx) => {
        await readProjectOrAbort(tx, projectId);
        const oldKeys: string[] = [];
        for (const set of await tx.listSetsOfProject(projectId)) {
          const key = bakedKeyOf(set);
          if (key !== undefined) oldKeys.push(key);
          const next = { ...set };
          delete next['baked'];
          await tx.put('sets', next);
        }
        await touchProject(tx, context, projectId, (project) => ({ ...project, textures: project.textures.filter((texture) => texture.source !== 'baked') }));
        return oldKeys;
      });
      if (!cleared.ok) return cleared;
      let firstFailure: StoreResult<void> | undefined;
      for (const key of cleared.value) {
        const removed = await blobs.delete(projectId, key);
        if (!removed.ok && !firstFailure) firstFailure = removed;
      }
      return firstFailure ?? storeSucceeded;
    },
  };
}

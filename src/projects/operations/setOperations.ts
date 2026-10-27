import type { BrushTileRecord } from '../../projection/engine';
import type { ProjectStore } from '../ProjectStore';
import { isPlainSetId, setBlobPrefix } from '../records/blobKeys';
import { pictureBlobKey, type PictureRecord } from '../records/pictureRecords';
import { pictureFileQueueOf } from './pictureFileQueue';
import { CURRENT_SCHEMA_VERSION, type ProjectRecord } from '../records/projectRecords';
import { migrateSavedSetRecord } from '../records/savedSetRecord';
import type { RecordTransaction } from '../storage/indexedDbRecords';
import { StoreAbort, storeFailure, type StoreResult } from '../storeError';
import { abortNotFound, readProjectOrAbort, storeSucceeded, timestampOf, touchProject, valueOrAbort, type StoreContext } from './storeContext';

type SetMethods = Pick<ProjectStore, 'saveSet' | 'loadSet' | 'deleteSet' | 'saveLayerValues' | 'saveBrushTiles' | 'loadBrushTiles' | 'markSetsNeedRebake' | 'saveBake' | 'clearOverrides'>;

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

/** The project without a set: its id and the active mark if it was the active set. Pictures made from the set stay (textures R14). */
function withoutSet(project: ProjectRecord, setId: string): ProjectRecord {
  const next = { ...project, setIds: project.setIds.filter((id) => id !== setId) };
  if (next.activeSetId === setId) delete next.activeSetId;
  return next;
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

  /**
   * Mode R35: a project lists a set it does not own. `ownerless`: the record is gone, so what is left of the set (files, tiles) goes too; otherwise
   * another project owns the record and only the listed id (and a bake of it) leaves this project. Nothing changes unless the project lists the id.
   */
  async function forgetListedSet(setId: string, projectId: string, ownerless: boolean): Promise<StoreResult<void>> {
    const listed = await database.run(['projects'], 'readonly', (tx) => tx.get('projects', projectId));
    if (!listed.ok) return listed;
    if (listed.value === undefined || !listed.value.setIds.includes(setId)) return storeSucceeded;
    if (ownerless && isPlainSetId(setId)) {
      const removedBlobs = await removeBlobsUnder(projectId, setBlobPrefix(setId));
      if (!removedBlobs.ok) return removedBlobs;
    }
    return database.run(['projects', 'brushTiles'], 'readwrite', async (tx) => {
      const project = await tx.get('projects', projectId);
      if (project === undefined || !project.setIds.includes(setId)) return;
      if (ownerless) await tx.removeTilesOfSet(setId);
      await touchProject(tx, context, projectId, (current) => withoutSet(current, setId));
    });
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

    async deleteSet(setId, listedIn) {
      const found = await database.run(['sets'], 'readonly', (tx) => tx.get('sets', setId));
      if (!found.ok) return found;
      if (found.value === undefined) return listedIn === undefined ? storeSucceeded : forgetListedSet(setId, listedIn, true);
      const projectId = found.value.projectId;
      if (listedIn !== undefined && listedIn !== projectId) return forgetListedSet(setId, listedIn, false); // not this project's set: never delete it
      const removedBlobs = await removeBlobsUnder(projectId, setBlobPrefix(setId)); // before the records; a failure keeps the record, though some files may already be gone
      if (!removedBlobs.ok) return removedBlobs;
      return database.run(['projects', 'sets', 'brushTiles'], 'readwrite', async (tx) => {
        await tx.removeTilesOfSet(setId);
        await tx.remove('sets', setId);
        await touchProject(tx, context, projectId, (project) => withoutSet(project, setId));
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

    // The picture goes under a fresh id, so an earlier picture is never overwritten; the records add it in one transaction. No slot changes and nothing is deleted.
    async saveBake(setId, png, sizePx) {
      const found = await database.run(['sets'], 'readonly', (tx) => readRawSetOrAbort(tx, setId));
      if (!found.ok) return found;
      const projectId = found.value.projectId;
      // The file and its record go through the picture-file queue as one job, so a sweep never sees the file without the record (textures R17).
      return pictureFileQueueOf(blobs).run(async (): Promise<StoreResult<PictureRecord>> => {
        const id = context.newId();
        const blobKey = pictureBlobKey(id);
        const written = await blobs.put(projectId, blobKey, png);
        if (!written.ok) return written;
        const stamp = timestampOf(context);
        const picture: PictureRecord = { id, channel: 'albedo', blobKey, width: sizePx, height: sizePx, createdAt: stamp, origin: { kind: 'bake', setId } };
        const committed = await database.run(['projects', 'sets'], 'readwrite', async (tx) => {
          const set = await readRawSetOrAbort(tx, setId);
          await readProjectOrAbort(tx, projectId);
          await tx.put('sets', { ...set, status: 'ready', baked: { sizePx, at: stamp } });
          await touchProject(tx, context, projectId, (project) => ({ ...project, pictures: [...project.pictures, picture] }));
        });
        if (!committed.ok) {
          await blobs.delete(projectId, blobKey); // nothing points at the new file
          return committed;
        }
        return { ok: true, value: picture };
      });
    },

    // Slots only (a re-unwrap, engine R47): the pictures stay, and so do the sets' baked markers.
    clearOverrides: (projectId) =>
      database.run(['projects'], 'readwrite', async (tx) => {
        await readProjectOrAbort(tx, projectId);
        await touchProject(tx, context, projectId, (project) => ({ ...project, slots: [] }));
      }),
  };
}

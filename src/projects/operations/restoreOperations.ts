import type { ProjectStore } from '../ProjectStore';
import { isPlainSetId } from '../records/blobKeys';
import { migrateProjectRecord } from '../records/migrateProjectRecord';
import { migrateSavedSetRecord } from '../records/savedSetRecord';
import { StoreAbort } from '../storage/indexedDbRecords';
import { storeFailure } from '../storeError';
import { isNeutralTile, isValidTile } from './setOperations';
import { timestampOf, valueOrAbort, type StoreContext } from './storeContext';

type RestoreMethods = Pick<ProjectStore, 'restoreProject'>;

const refuse = (message: string): never => {
  throw new StoreAbort(storeFailure('corrupt', message).error);
};

export function createRestoreOperations(context: StoreContext): RestoreMethods {
  return {
    restoreProject: (parts) =>
      context.database.run(['projects', 'sets', 'brushTiles'], 'readwrite', async (tx) => {
        const checked = valueOrAbort(migrateProjectRecord(parts.project));
        const sets = parts.sets.map((set) => valueOrAbort(migrateSavedSetRecord(set)));
        const setIds = sets.map((set) => set.id);
        for (const set of sets) {
          if (!isPlainSetId(set.id)) refuse('A projection set id may only use letters, digits, ".", "_" and "-".');
          if (set.projectId !== checked.id) refuse('A projection set names a different project.');
        }
        const listed = [...checked.setIds].sort();
        const present = [...setIds].sort();
        if (new Set(setIds).size !== setIds.length || listed.length !== present.length || listed.some((id, index) => id !== present[index])) refuse('The project\'s set list does not match its sets.');
        for (const tile of parts.tiles) {
          if (!setIds.includes(tile.setId)) refuse('A brush tile belongs to a set that is not in the project.');
          if (!isValidTile(tile)) refuse('A brush tile has the wrong size, layer or position.');
        }
        if ((await tx.get('projects', checked.id)) !== undefined) refuse('A project with that id already exists.');
        for (const id of setIds) if ((await tx.get('sets', id)) !== undefined) refuse('A projection set with that id already exists.');

        const project = { ...checked, updatedAt: timestampOf(context) };
        delete project.thumbnailKey;
        await tx.put('projects', project);
        for (const set of sets) await tx.put('sets', { ...set });
        for (const tile of parts.tiles) {
          if (!isNeutralTile(tile)) await tx.put('brushTiles', { setId: tile.setId, layerIndex: tile.layerIndex, tx: tile.tx, ty: tile.ty, size: tile.size, halfFloats: tile.halfFloats });
        }
        return project;
      }),
  };
}

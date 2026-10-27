import type { ClearSlotsScope, PictureTarget, ProjectStore } from '../ProjectStore';
import type { SlotRecord } from '../records/pictureRecords';
import { StoreAbort, storeFailure } from '../storeError';
import { pictureFileQueueOf } from './pictureFileQueue';
import { readProjectOrAbort, touchProject, type StoreContext } from './storeContext';

type PictureMethods = Pick<ProjectStore, 'applyPicture' | 'clearSlots' | 'deletePictures' | 'sweepOrphanPictures'>;

const PICTURES_PREFIX = 'pictures/';

const slotKey = (slot: { materialIndex: number; channel: string }): string => `${slot.materialIndex}:${slot.channel}`;

/** Whether the targets are a usable list: at least one, and no material twice. */
function isUsableTargetList(targets: PictureTarget[]): boolean {
  return targets.length > 0 && new Set(targets.map((target) => target.materialIndex)).size === targets.length;
}

/** The slots a clear removes, as a test over one slot. */
function isClearedBy(scope: ClearSlotsScope): (slot: SlotRecord) => boolean {
  if (scope === 'all') return () => true;
  if ('pictureIds' in scope) {
    const ids = new Set(scope.pictureIds);
    return (slot) => ids.has(slot.pictureId);
  }
  const keys = new Set(scope.slots.map(slotKey));
  return (slot) => keys.has(slotKey(slot));
}

export function createPictureOperations(context: StoreContext): PictureMethods {
  const { database, blobs } = context;

  return {
    // The picture's own channel is the slot's channel; a target replaces what its slot held, in one step for all targets.
    applyPicture: (projectId, pictureId, targets) =>
      database.run(['projects'], 'readwrite', async (tx) => {
        const project = await readProjectOrAbort(tx, projectId);
        const picture = project.pictures.find((candidate) => candidate.id === pictureId);
        if (!picture) throw new StoreAbort(storeFailure('not-found', 'That picture no longer exists.').error);
        if (!isUsableTargetList(targets)) throw new StoreAbort(storeFailure('corrupt', 'A picture needs one or more different materials to apply to.').error);
        const replaced = new Set(targets.map((target) => slotKey({ materialIndex: target.materialIndex, channel: picture.channel })));
        const added: SlotRecord[] = targets.map((target) => ({ materialIndex: target.materialIndex, materialName: target.materialName, channel: picture.channel, pictureId }));
        await touchProject(tx, context, projectId, (current) => ({ ...current, slots: [...current.slots.filter((slot) => !replaced.has(slotKey(slot))), ...added] }));
      }),

    clearSlots: (projectId, scope) =>
      database.run(['projects'], 'readwrite', async (tx) => {
        await readProjectOrAbort(tx, projectId);
        const isCleared = isClearedBy(scope);
        await touchProject(tx, context, projectId, (current) => ({ ...current, slots: current.slots.filter((slot) => !isCleared(slot)) }));
      }),

    // Per picture the slots and the record go in one step, then the file: a record never points at a deleted file, a crash leaves at most a stray file.
    async deletePictures(projectId, pictureIds, onProgress) {
      let deleted = 0;
      for (const [index, pictureId] of pictureIds.entries()) {
        const removed = await database.run(['projects'], 'readwrite', async (tx) => {
          const project = await readProjectOrAbort(tx, projectId);
          const picture = project.pictures.find((candidate) => candidate.id === pictureId);
          if (!picture) return undefined;
          await touchProject(tx, context, projectId, (current) => ({
            ...current,
            pictures: current.pictures.filter((candidate) => candidate.id !== pictureId),
            slots: current.slots.filter((slot) => slot.pictureId !== pictureId),
          }));
          return picture.blobKey;
        });
        if (!removed.ok) return { ok: false, error: removed.error, deleted };
        if (removed.value !== undefined) {
          deleted += 1; // the record is gone, so the picture is deleted; a file that will not go is swept as a stray on the next open
          const fileRemoved = await blobs.delete(projectId, removed.value);
          if (!fileRemoved.ok) return { ok: false, error: fileRemoved.error, deleted };
        }
        onProgress?.(index + 1, pictureIds.length);
      }
      return { ok: true, value: { deleted } };
    },

    // Through the picture-file queue, so a bake that has written its file but not yet its record is never seen as a stray.
    sweepOrphanPictures: (projectId) =>
      pictureFileQueueOf(blobs).run(async () => {
        const loaded = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, projectId));
        if (!loaded.ok) return loaded;
        let keys: string[];
        try {
          keys = await blobs.list(projectId, PICTURES_PREFIX);
        } catch {
          return storeFailure('storage-unavailable', 'The browser would not list this project\'s files.');
        }
        const listed = new Set(loaded.value.pictures.map((picture) => picture.blobKey));
        let deleted = 0;
        for (const key of keys) {
          if (listed.has(key)) continue;
          const removed = await blobs.delete(projectId, key);
          if (!removed.ok) return removed;
          deleted += 1;
        }
        return { ok: true as const, value: { deleted } };
      }),
  };
}

import type { ClearSlotsScope, DeletePicturesResult, PictureTarget, ProjectStore } from '../ProjectStore';
import { pictureBlobKey, type PictureRecord, type SlotRecord } from '../records/pictureRecords';
import { dropOwnedFiles, PROJECT_FILE_OWNERS } from '../records/projectFiles';
import type { ProjectRecord } from '../records/projectRecords';
import { StoreAbort, storeFailure, type StoreResult } from '../storeError';
import { pictureFileQueueOf } from './pictureFileQueue';
import { readProjectOrAbort, timestampOf, touchProject, type StoreContext } from './storeContext';

type PictureMethods = Pick<ProjectStore, 'saveGeneratedPicture' | 'applyPicture' | 'clearSlots' | 'deletePictures' | 'sweepOrphanPictures'>;

const slotKey = (slot: { materialIndex: number; channel: string }): string => `${slot.materialIndex}:${slot.channel}`;

/** The project without one picture and what goes with it, and the files to delete for it, the picture file first. */
const dropPicture = (project: ProjectRecord, pictureId: string) => dropOwnedFiles(project, (owner, current) => owner.dropForPicture?.(current, pictureId));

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
    // A fresh id, so an earlier picture is never overwritten; the file and the record go through the picture-file queue as one job (as a bake does).
    saveGeneratedPicture: (projectId, png, input) =>
      pictureFileQueueOf(blobs).run(async (): Promise<StoreResult<PictureRecord>> => {
        const id = context.newId();
        const blobKey = pictureBlobKey(id);
        const written = await blobs.put(projectId, blobKey, png);
        if (!written.ok) return written;
        const picture: PictureRecord = { id, channel: input.channel, blobKey, width: input.width, height: input.height, createdAt: timestampOf(context), origin: input.origin };
        const committed = await database.run(['projects'], 'readwrite', async (tx) => {
          await readProjectOrAbort(tx, projectId);
          await touchProject(tx, context, projectId, (project) => ({ ...project, pictures: [...project.pictures, picture] }));
        });
        if (!committed.ok) {
          await blobs.delete(projectId, blobKey); // nothing points at the new file
          return committed;
        }
        return { ok: true, value: picture };
      }),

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

    // Per picture the slots, the recipe and the record go in one step, then the files: a record never points at a deleted file, a crash leaves at most a stray file.
    // Through the picture-file queue (normal-reauthor I12): a save of the same picture is either before the delete (and removed by it) or after it (and answers 'gone').
    deletePictures: (projectId, pictureIds, onProgress) =>
      pictureFileQueueOf(blobs).run(async (): Promise<DeletePicturesResult> => {
        let deleted = 0;
        for (const [index, pictureId] of pictureIds.entries()) {
          const removed = await database.run(['projects'], 'readwrite', async (tx) => {
            const project = await readProjectOrAbort(tx, projectId);
            if (!project.pictures.some((candidate) => candidate.id === pictureId)) return undefined;
            const { removedKeys } = dropPicture(project, pictureId);
            await touchProject(tx, context, projectId, (current) => dropPicture(current, pictureId).project);
            return removedKeys;
          });
          if (!removed.ok) return { ok: false, error: removed.error, deleted };
          if (removed.value !== undefined) {
            deleted += 1; // the record is gone, so the picture is deleted; a file that will not go is swept as a stray on the next open
            for (const key of removed.value) {
              const fileRemoved = await blobs.delete(projectId, key);
              if (!fileRemoved.ok) return { ok: false, error: fileRemoved.error, deleted };
            }
          }
          onProgress?.(index + 1, pictureIds.length);
        }
        return { ok: true, value: { deleted } };
      }),

    // Through the picture-file queue, so a bake that has written its file but not yet its record is never seen as a stray.
    sweepOrphanPictures: (projectId) =>
      pictureFileQueueOf(blobs).run(async () => {
        const loaded = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, projectId));
        if (!loaded.ok) return loaded;
        const keys: string[] = [];
        try {
          // every folder is listed before anything is deleted
          for (const owner of PROJECT_FILE_OWNERS) for (const key of await blobs.list(projectId, owner.prefix)) keys.push(key);
        } catch {
          return storeFailure('storage-unavailable', 'The browser would not list this project\'s files.');
        }
        const listed = new Set(PROJECT_FILE_OWNERS.flatMap((owner) => owner.listKeys(loaded.value)));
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

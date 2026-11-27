import type { ProjectStore } from '../ProjectStore';
import type { ProjectRecord } from '../records/projectRecords';
import { StoreAbort, storeFailure, type StoreResult } from '../storeError';
import { pictureFileQueueOf } from './pictureFileQueue';
import { readProjectOrAbort, touchProject, type StoreContext } from './storeContext';
import { writeFilesThenCommit } from './writeFilesThenCommit';

type MasksMethods = Pick<ProjectStore, 'saveMasks' | 'rewriteGeneratedPicture'>;

export function createMasksOperations(context: StoreContext): MasksMethods {
  const { database, blobs } = context;
  const hasFile = async (projectId: string, key: string): Promise<boolean> => (await blobs.list(projectId, key)).includes(key);

  return {
    // Mask-mode R13, R15: the new labels file first, then the record, then the old file; a failure leaves the old record and file as they were.
    saveMasks: (projectId, record, labels) =>
      pictureFileQueueOf(blobs).run(async (): Promise<StoreResult<void>> => {
        const newKey = record === null ? null : record.labelsBlobKey;
        if (record !== null && labels === undefined && !(await hasFile(projectId, record.labelsBlobKey))) return storeFailure('corrupt', 'The material masks name a labels file that is not stored.'); // before the transaction: file work inside one would end it
        const newFiles = record !== null && labels !== undefined ? [{ key: record.labelsBlobKey, content: labels }] : [];
        return writeFilesThenCommit(context, projectId, newFiles, ['projects'], async (tx) => {
          const project = await readProjectOrAbort(tx, projectId);
          const replacedKey = project.masks?.labelsBlobKey;
          await touchProject(tx, context, projectId, (current): ProjectRecord => {
            const next = { ...current };
            if (record === null) delete next.masks;
            else next.masks = record;
            return next;
          });
          return { value: undefined, obsoleteKeys: replacedKey !== undefined && replacedKey !== newKey ? [replacedKey] : [] };
        });
      }),

    // Mask-mode R14: a new file under a new key, the record commit, then the old file; the picture id, its slots and its time stay.
    rewriteGeneratedPicture: (projectId, pictureId, png) =>
      pictureFileQueueOf(blobs).run(async (): Promise<StoreResult<void>> => {
        const loaded = await database.run(['projects'], 'readonly', (tx) => readProjectOrAbort(tx, projectId));
        if (!loaded.ok) return loaded;
        if (!loaded.value.pictures.some((picture) => picture.id === pictureId)) return storeFailure('not-found', 'That picture no longer exists.');
        const newKey = `pictures/${pictureId}-${context.newId()}.png`;
        return writeFilesThenCommit(context, projectId, [{ key: newKey, content: png }], ['projects'], async (tx) => {
          const project = await readProjectOrAbort(tx, projectId);
          const picture = project.pictures.find((candidate) => candidate.id === pictureId);
          if (picture === undefined) throw new StoreAbort(storeFailure('not-found', 'That picture no longer exists.').error);
          await touchProject(tx, context, projectId, (current) => ({ ...current, pictures: current.pictures.map((candidate) => (candidate.id === pictureId ? { ...candidate, blobKey: newKey } : candidate)) }));
          return { value: undefined, obsoleteKeys: [picture.blobKey] };
        });
      }),
  };
}

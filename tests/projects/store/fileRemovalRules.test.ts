// P4-S1: the order and the failure rules of every removal of a project's files, and what the stored record holds afterwards.
import { describe, expect, it, vi } from 'vitest';
import { storeFailure } from '../../../src/projects/storeError';
import { NEW_MESH, storeWithOwnedFiles, without } from './projectFileFixtures';
import { bytes, createTestStore, sampleNewProject } from './storeFixtures';

type Fixture = Awaited<ReturnType<typeof storeWithOwnedFiles>>;

const reunwrap = { modelBlobKey: 'model-new.glb', mesh: NEW_MESH };

/** The project as IndexedDB holds it, before any reader drops or nulls a field. */
async function storedRecord(test: Pick<Fixture, 'database' | 'projectId'>): Promise<Record<string, unknown>> {
  const found = await test.database.run(['projects'], 'readonly', (tx) => tx.get('projects', test.projectId));
  if (!found.ok) throw new Error(found.error.message);
  return found.value as unknown as Record<string, unknown>;
}

/** Writes down every file listing and file delete, in order. */
function recordFileCalls(test: Fixture, events: string[]): void {
  const list = test.blobs.list.bind(test.blobs);
  const remove = test.blobs.delete.bind(test.blobs);
  test.blobs.list = (projectId, prefix) => {
    events.push(`list ${prefix}`);
    return list(projectId, prefix);
  };
  test.blobs.delete = (projectId, key) => {
    events.push(`delete ${key}`);
    return remove(projectId, key);
  };
}

async function withStrays() {
  const test = await storeWithOwnedFiles();
  for (const key of ['normals/stray.png', 'masks/stray.png', 'pictures/stray.png']) await test.store.writeBlob(test.projectId, key, bytes(9));
  return { ...test, all: await test.files() };
}

describe('the order of the sweep (textures R17, mask-mode R22, normal-reauthor R19)', () => {
  it('textures R17 mask-mode R22 normal-reauthor R19 pictures, masks and normals are all listed, in that order, before any file is deleted', async () => {
    const test = await withStrays();
    const events: string[] = [];
    recordFileCalls(test, events);
    await test.store.sweepOrphanPictures(test.projectId);
    expect(events).toEqual(['list pictures/', 'list masks/', 'list normals/', 'delete pictures/stray.png', 'delete masks/stray.png', 'delete normals/stray.png']);
  });

  it('textures R17 when only the last folder cannot be listed, no stray of the folders listed before it is removed', async () => {
    const test = await withStrays();
    const list = test.blobs.list.bind(test.blobs);
    test.blobs.list = async (projectId, prefix) => {
      if (prefix === 'normals/') throw new Error('denied');
      return list(projectId, prefix);
    };
    const result = await test.store.sweepOrphanPictures(test.projectId);
    test.blobs.list = list;
    expect(!result.ok && result.error.code).toBe('storage-unavailable');
    expect(await test.files()).toEqual(test.all);
  });
});

describe('the stored record and the files after a model replacement (mask-mode R26, normal-reauthor R18)', () => {
  it('mask-mode R26 normal-reauthor R18 every file delete is tried, in order, and none of their failures fails the replacement', async () => {
    const test = await storeWithOwnedFiles();
    const remove = vi.spyOn(test.blobs, 'delete').mockImplementation(async () => storeFailure('storage-unavailable', 'no'));
    expect(await test.store.replaceProjectModel(test.projectId, reunwrap)).toEqual({ ok: true, value: undefined });
    expect(remove.mock.calls.map(([, key]) => key)).toEqual([test.labelsKey, test.firstBaseKey, test.secondBaseKey, 'model-edit-1.glb']);
  });

  it('mask-mode R26 normal-reauthor R18 the stored record has no masks and no recipes field at all, and its other fields stay', async () => {
    const test = await storeWithOwnedFiles();
    const before = Object.keys(await storedRecord(test));
    await test.store.replaceProjectModel(test.projectId, reunwrap);
    expect(Object.keys(await storedRecord(test))).toEqual(before.filter((field) => field !== 'masks' && field !== 'normalRecipes'));
  });

  it('mask-mode R26 normal-reauthor R18 a project that has neither gets neither field and loses no file but the replaced edit', async () => {
    const test = await createTestStore();
    await test.store.createProject(sampleNewProject());
    const remove = vi.spyOn(test.blobs, 'delete');
    await test.store.replaceProjectModel('id-1', reunwrap);
    const record = await storedRecord({ database: test.database, projectId: 'id-1' });
    expect(['masks' in record, 'normalRecipes' in record]).toEqual([false, false]);
    expect(remove).not.toHaveBeenCalled();
  });
});

describe('the steps of deleting pictures (textures R9, R11, normal-reauthor R17)', () => {
  it('textures R11 normal-reauthor R17 per picture: one record write, then the picture file, then its base, then progress, unknown ids included', async () => {
    const test = await storeWithOwnedFiles();
    const events: string[] = [];
    recordFileCalls(test, events);
    const run = test.database.run.bind(test.database);
    test.database.run = (stores, mode, work) =>
      run(stores, mode, (tx) => {
        if (mode === 'readwrite') {
          events.push(`transaction ${stores.join()}`);
          const put = tx.put.bind(tx);
          tx.put = (store, value) => {
            events.push(`write ${store}`);
            return put(store, value);
          };
        }
        return work(tx);
      });
    const result = await test.store.deletePictures(test.projectId, [test.first.id, 'unknown', test.second.id], (done, total) => events.push(`progress ${done}/${total}`));
    expect(result).toEqual({ ok: true, value: { deleted: 2 } });
    expect(events).toEqual([
      'transaction projects',
      'write projects',
      `delete ${test.first.blobKey}`,
      `delete ${test.firstBaseKey}`,
      'progress 1/3',
      'transaction projects',
      'progress 2/3',
      'transaction projects',
      'write projects',
      `delete ${test.second.blobKey}`,
      `delete ${test.secondBaseKey}`,
      'progress 3/3',
    ]);
  });

  it('textures R9 an unknown id changes neither the record nor any file', async () => {
    const test = await storeWithOwnedFiles();
    const [record, files] = [await storedRecord(test), await test.files()];
    test.advance(60);
    expect(await test.store.deletePictures(test.projectId, ['unknown'])).toEqual({ ok: true, value: { deleted: 0 } });
    expect(await storedRecord(test)).toEqual(record);
    expect(await test.files()).toEqual(files);
  });

  it('normal-reauthor R17 the stored record keeps the other recipe, and has no recipes field once the last one is gone', async () => {
    const test = await storeWithOwnedFiles();
    await test.store.deletePictures(test.projectId, [test.first.id]);
    expect(await storedRecord(test)).toMatchObject({ normalRecipes: [{ pictureId: test.second.id }] });
    await test.store.deletePictures(test.projectId, [test.second.id]);
    expect('normalRecipes' in (await storedRecord(test))).toBe(false);
  });

  it('mask-mode R14 deleting a picture the masks own leaves the stored masks record as it was', async () => {
    const test = await storeWithOwnedFiles();
    const before = await storedRecord(test);
    await test.store.deletePictures(test.projectId, [test.owned.id]);
    const after = await storedRecord(test);
    expect(after['masks']).toEqual(before['masks']);
    expect(after['masks']).toMatchObject({ roughPictureId: test.owned.id });
  });

  it('textures R9 deleting a picture leaves every other file', async () => {
    const test = await storeWithOwnedFiles();
    const before = await test.files();
    await test.store.deletePictures(test.projectId, [test.second.id]);
    expect(await test.files()).toEqual(without(before, test.second.blobKey, test.secondBaseKey));
  });
});

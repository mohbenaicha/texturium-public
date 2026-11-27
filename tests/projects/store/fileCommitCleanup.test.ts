// P4-S2: how a file write cleans up after itself: which files it deletes, in which order, and what a delete that fails changes. Adds to fileCommitFailures.test.ts.
import { describe, expect, it, vi } from 'vitest';
import { storeFailure } from '../../../src/projects/storeError';
import { storeWithOwnedFiles, without } from './projectFileFixtures';
import { blobBytes, bytes, refuseNextCommit } from './storeFixtures';
import { masksRecordFor } from './storedFormatScript';

const params = { slopeDeg: 50, seamRadius: 2, seamFlatten: 40, sharpness: 0 };

/** The owned-files project plus a generated normal map that has no recipe yet, and the two-file save of it. */
async function adopted() {
  const test = await storeWithOwnedFiles();
  const saved = await test.store.saveGeneratedPicture(test.projectId, bytes(7), { channel: 'normal', width: 8, height: 8, origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gemini-3-pro-image' } });
  if (!saved.ok) throw new Error(saved.error.message);
  const before = await test.files();
  const deletes = vi.spyOn(test.blobs, 'delete');
  const save = () => test.store.saveNormalEdit(test.projectId, { pictureId: saved.value.id, png: bytes(8), params, base: bytes(9) });
  const deletedKeys = () => deletes.mock.calls.map(([, key]) => key);
  return { ...test, picture: saved.value, before, deletes, deletedKeys, save };
}
type Adopted = Awaited<ReturnType<typeof adopted>>;

/** Takes the picture out of the record just before the next record write, as a delete running meanwhile would. */
async function removeBeforeNextCommit(test: Adopted): Promise<void> {
  const stored = await test.record();
  const run = test.database.run.bind(test.database);
  test.database.run = async (stores, mode, work) => {
    if (mode === 'readwrite') {
      test.database.run = run;
      await run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...stored, pictures: stored.pictures.filter((picture) => picture.id !== test.picture.id) }));
    }
    return run(stores, mode, work);
  };
}

const NEW_PICTURE = /^pictures\//;
const NEW_BASE = /^normals\//;

describe('S2 cleanup after a file write', () => {
  it('normal-reauthor R13 a refused record write deletes the new files, the newest first', async () => {
    const test = await adopted();
    refuseNextCommit(test.database);
    expect((await test.save()).ok).toBe(false);
    expect(test.deletedKeys()).toEqual([expect.stringMatching(NEW_PICTURE), expect.stringMatching(NEW_BASE)]);
    expect(await test.files()).toEqual(test.before);
  });

  it("normal-reauthor I12 a 'gone' answer deletes the new files, the newest first, and no old file", async () => {
    const test = await adopted();
    await removeBeforeNextCommit(test);
    expect(await test.save()).toEqual({ ok: true, value: 'gone' });
    expect(test.deletedKeys()).toEqual([expect.stringMatching(NEW_PICTURE), expect.stringMatching(NEW_BASE)]);
    expect(test.deletedKeys()).not.toContain(test.picture.blobKey);
    expect(await test.files()).toEqual(test.before);
  });

  it('normal-reauthor R13 a cleanup delete that fails keeps the record error and the other new file is still deleted', async () => {
    const test = await adopted();
    refuseNextCommit(test.database);
    test.deletes.mockImplementationOnce(async () => storeFailure('storage-unavailable', 'no'));
    const result = await test.save();
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(without(await test.files(), ...test.before)).toEqual([expect.stringMatching(NEW_PICTURE)]);
  });

  it('normal-reauthor R13 a success deletes only the replaced picture file', async () => {
    const test = await adopted();
    expect(await test.save()).toEqual({ ok: true, value: 'saved' });
    expect(test.deletedKeys()).toEqual([test.picture.blobKey]);
  });

  it('mask-mode R15 labels sent under the stored key are kept after the record write', async () => {
    const test = await storeWithOwnedFiles();
    const deletes = vi.spyOn(test.blobs, 'delete');
    expect((await test.store.saveMasks(test.projectId, masksRecordFor('labels-1'), bytes(8))).ok).toBe(true);
    expect(deletes).not.toHaveBeenCalled();
    expect(await blobBytes(await test.store.readBlob(test.projectId, test.labelsKey))).toEqual([8]);
  });
});

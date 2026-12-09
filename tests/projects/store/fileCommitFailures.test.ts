// P4-S0: the failure rules of every write that stores files and then commits a record: a failure keeps the old records and files.
import { describe, expect, it, vi } from 'vitest';
import { storeFailure, type StoreResult } from '../../../src/projects/storeError';
import { storeWithOwnedFiles, without } from './projectFileFixtures';
import { bytes, refuseNextCommit } from './storeFixtures';
import { masksRecordFor, toPlain } from './storedFormatScript';

type Fixture = Awaited<ReturnType<typeof storeWithOwnedFiles>>;

const params = { slopeDeg: 50, seamRadius: 2, seamFlatten: 40, sharpness: 0 };

/** The owned-files project plus a generated normal map that has no recipe yet (an "adopted" picture). */
async function ready() {
  const test = await storeWithOwnedFiles();
  const saved = await test.store.saveGeneratedPicture(test.projectId, bytes(7), { channel: 'normal', width: 8, height: 8, origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gemini-3-pro-image' } });
  if (!saved.ok) throw new Error(saved.error.message);
  return { ...test, adopted: saved.value };
}
type Ready = Awaited<ReturnType<typeof ready>>;

/** Everything a failed write must leave as it was: the project, its set and every file with its bytes. */
async function stateOf(test: Fixture) {
  const files: [string, unknown][] = [];
  for (const key of await test.files()) files.push([key, await toPlain(await test.store.readBlob(test.projectId, key))]);
  return { project: await test.record(), set: await test.store.loadSet('set-1'), files };
}

interface FileWrite {
  name: string; // starts with the requirement ID
  run(test: Ready): Promise<StoreResult<unknown>>;
  /** How many new files a success leaves, and the files it removes. */
  added: number;
  replaced(test: Ready): string[];
}

const WRITES: FileWrite[] = [
  { name: 'textures R12 saveBake', run: (t) => t.store.saveBake('set-1', bytes(8), 16), added: 1, replaced: () => [] },
  {
    name: 'textures R17 saveGeneratedPicture',
    run: (t) => t.store.saveGeneratedPicture(t.projectId, bytes(8), { channel: 'metal', width: 8, height: 8, origin: { kind: 'masks', setId: 'set-1' } }),
    added: 1,
    replaced: () => [],
  },
  { name: 'mask-mode R15 saveMasks with new labels', run: (t) => t.store.saveMasks(t.projectId, masksRecordFor('labels-2'), bytes(8)), added: 1, replaced: (t) => [t.labelsKey] },
  { name: 'mask-mode R14 rewriteGeneratedPicture', run: (t) => t.store.rewriteGeneratedPicture(t.projectId, t.owned.id, bytes(8)), added: 1, replaced: (t) => [t.owned.blobKey] },
  { name: 'normal-reauthor R17 attachNormalRecipe', run: (t) => t.store.attachNormalRecipe(t.projectId, { pictureId: t.adopted.id, base: bytes(8), baseKind: 'height', params }), added: 1, replaced: () => [] },
  { name: 'normal-reauthor R13 saveNormalEdit of a picture with a recipe', run: (t) => t.store.saveNormalEdit(t.projectId, { pictureId: t.first.id, png: bytes(8), params }), added: 1, replaced: (t) => [t.first.blobKey] },
  { name: 'normal-reauthor R13 saveNormalEdit of an adopted picture', run: (t) => t.store.saveNormalEdit(t.projectId, { pictureId: t.adopted.id, png: bytes(8), params, base: bytes(9) }), added: 2, replaced: (t) => [t.adopted.blobKey] },
];

describe.each(WRITES)('$name: files and record stay together', ({ name, run, added, replaced }) => {
  it(`${name}: a refused file write gives its error and changes no record and no file`, async () => {
    const test = await ready();
    const before = await stateOf(test);
    test.blobs.failNextWrite('quota-exceeded');
    const result = await run(test);
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(await stateOf(test)).toEqual(before);
  });

  it(`${name}: a refused record write gives its error, removes the new files and keeps the old ones`, async () => {
    const test = await ready();
    const before = await stateOf(test);
    refuseNextCommit(test.database);
    const result = await run(test);
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(await stateOf(test)).toEqual(before);
  });

  it(`${name}: a success adds the new file and removes only the file it replaced`, async () => {
    const test = await ready();
    const before = await test.files();
    expect((await run(test)).ok).toBe(true);
    const after = await test.files();
    expect(without(before, ...after)).toEqual(replaced(test));
    expect(without(after, ...before)).toHaveLength(added);
  });
});

const REPLACING = WRITES.filter((write) => ['mask-mode R15 saveMasks with new labels', 'mask-mode R14 rewriteGeneratedPicture', 'normal-reauthor R13 saveNormalEdit of a picture with a recipe'].includes(write.name));

describe.each(REPLACING)('$name: an old file that stays behind', ({ name, run, replaced }) => {
  it(`${name}: a replaced file that will not go does not fail the write, and the sweep removes it`, async () => {
    const test = await ready();
    vi.spyOn(test.blobs, 'delete').mockImplementationOnce(async () => storeFailure('storage-unavailable', 'no'));
    expect((await run(test)).ok).toBe(true);
    expect(await test.files()).toEqual(expect.arrayContaining(replaced(test)));
    expect(await test.store.sweepOrphanPictures(test.projectId)).toEqual({ ok: true, value: { deleted: 1 } });
  });
});

describe('the other failures of a file write', () => {
  it('normal-reauthor R13 a refused picture file after the base of an adopted picture removes the base too', async () => {
    const test = await ready();
    const before = await stateOf(test);
    const put = test.blobs.put.bind(test.blobs);
    let puts = 0;
    test.blobs.put = (projectId, key, blob) => {
      if (++puts === 2) test.blobs.failNextWrite('quota-exceeded');
      return put(projectId, key, blob);
    };
    const result = await test.store.saveNormalEdit(test.projectId, { pictureId: test.adopted.id, png: bytes(8), params, base: bytes(9) });
    expect(puts).toBe(2);
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(await stateOf(test)).toEqual(before);
  });

  it("normal-reauthor I12 a picture removed between the read and the record write answers 'gone' and leaves no new file", async () => {
    const test = await ready();
    const before = await test.files();
    const stored = await test.record();
    const run = test.database.run.bind(test.database);
    test.database.run = async (stores, mode, work) => {
      if (mode === 'readwrite') {
        test.database.run = run;
        await run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...stored, pictures: stored.pictures.filter((picture) => picture.id !== test.adopted.id) }));
      }
      return run(stores, mode, work);
    };
    expect(await test.store.saveNormalEdit(test.projectId, { pictureId: test.adopted.id, png: bytes(8), params, base: bytes(9) })).toEqual({ ok: true, value: 'gone' });
    expect(await test.files()).toEqual(before);
  });

  it('mask-mode R15 a refused record-only change keeps the labels file and the record', async () => {
    const test = await ready();
    const before = await stateOf(test);
    refuseNextCommit(test.database);
    const result = await test.store.saveMasks(test.projectId, { ...before.project.masks!, metalPictureId: 'x' });
    expect(result.ok).toBe(false);
    expect(await stateOf(test)).toEqual(before);
  });

  it('mask-mode R15 a refused removal keeps the record and its labels file', async () => {
    const test = await ready();
    const before = await stateOf(test);
    refuseNextCommit(test.database);
    expect((await test.store.saveMasks(test.projectId, null)).ok).toBe(false);
    expect(await stateOf(test)).toEqual(before);
  });
});

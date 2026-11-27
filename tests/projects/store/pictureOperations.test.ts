import { describe, expect, it, vi } from 'vitest';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import type { PictureRecord } from '../../../src/projects/records/pictureRecords';
import { storeFailure } from '../../../src/projects/storeError';
import { storeWithOwnedFiles, without } from './projectFileFixtures';
import { blobBytes, bytes, createTestStore, refuseNextCommit, sampleNewProject, sampleNewSet } from './storeFixtures';

async function storeWithSet() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  await test.store.saveSet('id-1', sampleNewSet('set-1'));
  return test;
}

async function bake(store: ProjectStore, fill: number): Promise<PictureRecord> {
  const saved = await store.saveBake('set-1', bytes(fill), 1024);
  if (!saved.ok) throw new Error(saved.error.message);
  return saved.value;
}

const targets = [
  { materialIndex: 0, materialName: 'Body' },
  { materialIndex: 1, materialName: 'Visor' },
];

async function projectOf(store: ProjectStore) {
  const loaded = await store.loadProject('id-1');
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value;
}

describe('a new project (textures R17, projects R9)', () => {
  it('textures R17 starts at the current schema version with no pictures and no slots, and stores the model file only', async () => {
    const { store, blobs } = await storeWithSet();
    const project = await projectOf(store);
    expect(project).toMatchObject({ schemaVersion: 7, pictures: [], slots: [] });
    expect(await blobs.list('id-1')).toEqual(['model.glb']);
  });
});

describe('saveBake stores a picture (textures R12)', () => {
  it('textures R12 writes one picture file, returns its record, marks the set baked, and changes no slot', async () => {
    const { store, blobs } = await storeWithSet();
    const picture = await bake(store, 7);
    expect(picture).toMatchObject({ channel: 'albedo', width: 1024, height: 1024, origin: { kind: 'bake', setId: 'set-1' } });
    expect(picture.blobKey).toBe(`pictures/${picture.id}.png`);
    expect(await blobBytes(await store.readBlob('id-1', picture.blobKey))).toEqual([7]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([picture.blobKey]);
    const project = await projectOf(store);
    expect(project.pictures).toEqual([picture]);
    expect(project.slots).toEqual([]);
    const set = await store.loadSet('set-1');
    expect(set.ok && set.value.status).toBe('ready');
    expect(set.ok && set.value.baked).toEqual({ sizePx: 1024, at: '2026-10-18T10:00:00.000Z' });
  });

  it('textures R12 a second bake of the same set leaves the first picture and its file in place', async () => {
    const { store, blobs } = await storeWithSet();
    const first = await bake(store, 1);
    const second = await bake(store, 2);
    expect(second.id).not.toBe(first.id);
    expect((await projectOf(store)).pictures.map((picture) => picture.id)).toEqual([first.id, second.id]);
    expect(await blobs.list('id-1', 'pictures/')).toHaveLength(2);
    expect(await blobBytes(await store.readBlob('id-1', first.blobKey))).toEqual([1]);
  });

  it('textures R12 a bake that cannot be committed leaves no file and no record', async () => {
    const { store, blobs, database } = await storeWithSet();
    await database.run(['projects'], 'readwrite', (tx) => tx.remove('projects', 'id-1'));
    const saved = await store.saveBake('set-1', bytes(5), 512);
    expect(saved.ok).toBe(false);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([]);
  });

  it('textures R12 a file that cannot be written is a failure with no record', async () => {
    const { store, blobs } = await storeWithSet();
    blobs.failNextWrite('quota-exceeded');
    const saved = await store.saveBake('set-1', bytes(5), 512);
    expect(!saved.ok && saved.error.code).toBe('quota-exceeded');
    expect((await projectOf(store)).pictures).toEqual([]);
  });

  it('textures R14 deleting the set leaves its picture, its file and its slots alone', async () => {
    const { store } = await storeWithSet();
    const picture = await bake(store, 3);
    await store.applyPicture('id-1', picture.id, targets);
    expect(await store.deleteSet('set-1', 'id-1')).toEqual({ ok: true, value: undefined });
    const project = await projectOf(store);
    expect(project.setIds).toEqual([]);
    expect(project.pictures).toEqual([picture]);
    expect(project.slots).toHaveLength(2);
    expect(await blobBytes(await store.readBlob('id-1', picture.blobKey))).toEqual([3]);
  });
});

describe('applyPicture (textures R7)', () => {
  it('textures R7 sets the picture\'s channel for every target and replaces what a slot held', async () => {
    const { store } = await storeWithSet();
    const first = await bake(store, 1);
    const second = await bake(store, 2);
    expect(await store.applyPicture('id-1', first.id, targets)).toEqual({ ok: true, value: undefined });
    expect((await projectOf(store)).slots).toEqual([
      { materialIndex: 0, materialName: 'Body', channel: 'albedo', pictureId: first.id },
      { materialIndex: 1, materialName: 'Visor', channel: 'albedo', pictureId: first.id },
    ]);
    await store.applyPicture('id-1', second.id, [targets[1]!]);
    const slots = (await projectOf(store)).slots;
    expect(slots).toHaveLength(2);
    expect(slots.find((slot) => slot.materialIndex === 1)?.pictureId).toBe(second.id);
    expect(slots.find((slot) => slot.materialIndex === 0)?.pictureId).toBe(first.id);
  });

  it('textures R7 an unknown picture is not-found, a repeated target or an empty list is corrupt, and nothing is written', async () => {
    const { store } = await storeWithSet();
    const picture = await bake(store, 1);
    const unknown = await store.applyPicture('id-1', 'nope', targets);
    expect(!unknown.ok && unknown.error.code).toBe('not-found');
    const repeated = await store.applyPicture('id-1', picture.id, [targets[0]!, targets[0]!]);
    expect(!repeated.ok && repeated.error.code).toBe('corrupt');
    const empty = await store.applyPicture('id-1', picture.id, []);
    expect(!empty.ok && empty.error.code).toBe('corrupt');
    expect((await projectOf(store)).slots).toEqual([]);
  });

  it('textures R7 an unknown project is not-found', async () => {
    const { store } = await storeWithSet();
    const result = await store.applyPicture('nope', 'x', targets);
    expect(!result.ok && result.error.code).toBe('not-found');
  });
});

describe('clearSlots and clearOverrides (textures R9, R10, R19)', () => {
  async function appliedTwice() {
    const test = await storeWithSet();
    const first = await bake(test.store, 1);
    const second = await bake(test.store, 2);
    await test.store.applyPicture('id-1', first.id, [targets[0]!]);
    await test.store.applyPicture('id-1', second.id, [targets[1]!]);
    return { ...test, first, second };
  }

  it('textures R9 clears the slots that show the named pictures and keeps the pictures and their files', async () => {
    const { store, blobs, first, second } = await appliedTwice();
    expect(await store.clearSlots('id-1', { pictureIds: [first.id] })).toEqual({ ok: true, value: undefined });
    const project = await projectOf(store);
    expect(project.slots.map((slot) => slot.pictureId)).toEqual([second.id]);
    expect(project.pictures).toHaveLength(2);
    expect(await blobs.list('id-1', 'pictures/')).toHaveLength(2);
  });

  it('textures R7 clears single slots by material and channel; a slot without a record is skipped', async () => {
    const { store, second } = await appliedTwice();
    await store.clearSlots('id-1', { slots: [{ materialIndex: 0, channel: 'albedo' }, { materialIndex: 5, channel: 'normal' }] });
    expect((await projectOf(store)).slots.map((slot) => slot.pictureId)).toEqual([second.id]);
  });

  it('textures R10 "all" clears every slot', async () => {
    const { store } = await appliedTwice();
    await store.clearSlots('id-1', 'all');
    expect((await projectOf(store)).slots).toEqual([]);
  });

  it('textures R19 clearOverrides clears every slot and keeps every picture', async () => {
    const { store } = await appliedTwice();
    expect(await store.clearOverrides('id-1')).toEqual({ ok: true, value: undefined });
    const project = await projectOf(store);
    expect(project.slots).toEqual([]);
    expect(project.pictures).toHaveLength(2);
  });

  it('textures R19 replacing the model clears the slots in the same step and keeps the pictures', async () => {
    const { store } = await appliedTwice();
    const project = await projectOf(store);
    await store.writeBlob('id-1', 'model-new.glb', bytes(9));
    expect(await store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: project.mesh })).toEqual({ ok: true, value: undefined });
    const replaced = await projectOf(store);
    expect(replaced.slots).toEqual([]);
    expect(replaced.pictures).toHaveLength(2);
    expect(replaced.modelBlobKey).toBe('model-new.glb');
  });

  it('textures R17 a stale whole-record save cannot drop pictures or slots', async () => {
    const { store } = await appliedTwice();
    const stale = { ...(await projectOf(store)), pictures: [], slots: [] };
    await store.saveProject(stale);
    const project = await projectOf(store);
    expect(project.pictures).toHaveLength(2);
    expect(project.slots).toHaveLength(2);
  });
});

describe('deletePictures (textures R9, R11)', () => {
  it('textures R9 removes the slots and the record, then the file, of each named picture', async () => {
    const { store, blobs } = await storeWithSet();
    const first = await bake(store, 1);
    const second = await bake(store, 2);
    await store.applyPicture('id-1', first.id, targets);
    const result = await store.deletePictures('id-1', [first.id]);
    expect(result).toEqual({ ok: true, value: { deleted: 1 } });
    const project = await projectOf(store);
    expect(project.pictures.map((picture) => picture.id)).toEqual([second.id]);
    expect(project.slots).toEqual([]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([second.blobKey]);
  });

  it('textures R11 reports progress per picture, skips an unknown id and survives a file that is already gone', async () => {
    const { store, blobs } = await storeWithSet();
    const first = await bake(store, 1);
    const second = await bake(store, 2);
    await blobs.delete('id-1', first.blobKey);
    const progress: [number, number][] = [];
    const result = await store.deletePictures('id-1', [first.id, 'unknown', second.id], (done, total) => progress.push([done, total]));
    expect(result).toEqual({ ok: true, value: { deleted: 2 } });
    expect(progress.at(-1)).toEqual([3, 3]);
    expect((await projectOf(store)).pictures).toEqual([]);
  });

  it('textures R11 a failing file delete stops the run; a picture whose record is gone counts as deleted, so what is reported matches what is listed', async () => {
    const { store, blobs } = await storeWithSet();
    const first = await bake(store, 1);
    const second = await bake(store, 2);
    const third = await bake(store, 3);
    let calls = 0;
    const realDelete = blobs.delete.bind(blobs);
    blobs.delete = async (projectId, key) => {
      calls += 1;
      if (calls === 2) return { ok: false, error: { code: 'storage-unavailable', message: 'The disk refused.' } };
      return realDelete(projectId, key);
    };
    const result = await store.deletePictures('id-1', [first.id, second.id, third.id]);
    expect(result).toMatchObject({ ok: false, error: { message: 'The disk refused.' }, deleted: 2 });
    // the second picture's record is gone (records go first): only a leftover file remains, which the next sweep removes
    expect((await projectOf(store)).pictures.map((picture) => picture.id)).toEqual([third.id]);
    expect(await blobs.list('id-1', 'pictures/')).toContain(second.blobKey);
    expect(await store.sweepOrphanPictures('id-1')).toEqual({ ok: true, value: { deleted: 1 } });
  });
});

describe('sweepOrphanPictures (textures R17)', () => {
  it('textures R17 deletes picture files that no record lists and keeps the listed ones', async () => {
    const { store, blobs } = await storeWithSet();
    const picture = await bake(store, 1);
    await store.writeBlob('id-1', 'pictures/stray.png', bytes(9));
    expect(await store.sweepOrphanPictures('id-1')).toEqual({ ok: true, value: { deleted: 1 } });
    expect(await blobs.list('id-1', 'pictures/')).toEqual([picture.blobKey]);
  });

  it('textures R17 a sweep that runs while a bake is being saved never deletes the bake\'s file', async () => {
    const { store, blobs } = await storeWithSet();
    const realList = blobs.list.bind(blobs);
    let openGate!: () => void;
    const gate = new Promise<void>((resolve) => {
      openGate = resolve;
    });
    blobs.list = async (...args: Parameters<typeof realList>) => {
      await gate; // the sweep has read the records and waits to list the files
      return realList(...args);
    };
    const sweeping = store.sweepOrphanPictures('id-1');
    const baking = store.saveBake('set-1', bytes(5), 1024);
    await new Promise((resolve) => setTimeout(resolve, 40)); // the bake gets as far as it can while the sweep waits
    openGate();
    const [swept, baked] = await Promise.all([sweeping, baking]);
    expect(swept).toMatchObject({ ok: true });
    if (!baked.ok) throw new Error('bake failed');
    expect(await blobBytes(await store.readBlob('id-1', baked.value.blobKey))).toEqual([5]);
    expect((await projectOf(store)).pictures.map((picture) => picture.id)).toEqual([baked.value.id]);
  });
});

describe('deleting a project (textures R21)', () => {
  it('textures R21 removes its picture files with the rest of its folder', async () => {
    const { store, blobs } = await storeWithSet();
    await bake(store, 1);
    await store.deleteProjects(['id-1']);
    expect(await blobs.list('id-1')).toEqual([]);
  });
});

describe('a project made before pictures existed (textures R22)', () => {
  async function withOldProject() {
    const test = await storeWithSet();
    await test.database.run(['projects'], 'readwrite', async (tx) => {
      const stored = await tx.get('projects', 'id-1');
      await tx.put('projects', { ...stored, schemaVersion: 1, textures: [] } as never); // the old shape, which the current type no longer has
    });
    return test;
  }

  it('textures R22 loading it is schema-too-old with the delete message', async () => {
    const { store } = await withOldProject();
    const loaded = await store.loadProject('id-1');
    expect(!loaded.ok && loaded.error).toEqual({ code: 'schema-too-old', message: 'This project was made by an older version of the app and cannot be opened. Delete it.' });
  });

  it('textures R22 the list shows it as unreadable with that message', async () => {
    const { store } = await withOldProject();
    const listed = await store.listProjects();
    expect(listed.ok && listed.value).toEqual([
      expect.objectContaining({ id: 'id-1', name: 'Skarrik helmet', unreadable: 'This project was made by an older version of the app and cannot be opened. Delete it.' }),
    ]);
  });

  it('textures R22 it can be deleted with its sets and files', async () => {
    const { store, blobs } = await withOldProject();
    expect(await store.deleteProjects(['id-1'])).toEqual({ ok: true, value: undefined });
    const set = await store.loadSet('set-1');
    expect(!set.ok && set.error.code).toBe('not-found');
    expect(await blobs.list('id-1')).toEqual([]);
    const listed = await store.listProjects();
    expect(listed.ok && listed.value).toEqual([]);
  });
});

// P4-S0: what the sweep and a picture delete remove when a project holds every kind of file (the file knowledge P4-S1 gathers in one table).
describe('the sweep over a project with every kind of file (textures R17, mask-mode R22, normal-reauthor R19)', () => {
  const STRAYS = ['pictures/stray.png', 'masks/stray.png', 'normals/stray.png'];
  const UNSWEPT = ['references/stray', 'reference-originals/stray', 'model-stray.glb', 'model-edit-stray.glb', 'sets/ghost/images/0', 'stray.bin'];

  async function withStrays() {
    const test = await storeWithOwnedFiles();
    const listed = await test.files();
    for (const key of [...STRAYS, ...UNSWEPT]) await test.store.writeBlob(test.projectId, key, bytes(9));
    return { ...test, listed, all: await test.files() };
  }

  it('textures R17 mask-mode R22 normal-reauthor R19 exactly the strays under pictures/, masks/ and normals/ go; every listed file and every other folder stays', async () => {
    const test = await withStrays();
    expect(await test.store.sweepOrphanPictures(test.projectId)).toEqual({ ok: true, value: { deleted: 3 } });
    expect(await test.files()).toEqual(without(test.all, ...STRAYS));
    expect(await test.files()).toEqual(expect.arrayContaining(test.listed));
  });

  it('textures R17 a refused delete returns that error and no further file is removed', async () => {
    const test = await withStrays();
    test.blobs.failNextWrite('quota-exceeded');
    const result = await test.store.sweepOrphanPictures(test.projectId);
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(await test.files()).toEqual(test.all);
  });

  it('textures R17 files that cannot be listed give storage-unavailable and nothing is removed', async () => {
    const test = await withStrays();
    const list = test.blobs.list;
    test.blobs.list = async () => Promise.reject(new Error('denied'));
    const result = await test.store.sweepOrphanPictures(test.projectId);
    test.blobs.list = list;
    expect(!result.ok && result.error.code).toBe('storage-unavailable');
    expect(await test.files()).toEqual(test.all);
  });

  it('textures R17 a project whose record is gone is not-found and its files are left alone', async () => {
    const test = await withStrays();
    await test.database.run(['projects'], 'readwrite', (tx) => tx.remove('projects', test.projectId));
    const result = await test.store.sweepOrphanPictures(test.projectId);
    expect(!result.ok && result.error.code).toBe('not-found');
    expect(await test.files()).toEqual(test.all);
  });
});

describe('what deleting a picture removes (textures R9, normal-reauthor R17)', () => {
  it('normal-reauthor R17 only its picture file and its base go, picture file first; the other recipe, the masks, references, models and set images stay', async () => {
    const test = await storeWithOwnedFiles();
    const before = await test.files();
    const remove = vi.spyOn(test.blobs, 'delete');
    expect(await test.store.deletePictures(test.projectId, [test.first.id])).toEqual({ ok: true, value: { deleted: 1 } });
    expect(remove.mock.calls.map(([, key]) => key)).toEqual([test.first.blobKey, test.firstBaseKey]);
    expect(await test.files()).toEqual(without(before, test.first.blobKey, test.firstBaseKey));
    const record = await test.record();
    expect(record.normalRecipes?.map((recipe) => recipe.pictureId)).toEqual([test.second.id]);
    expect(record.slots).toEqual([]);
  });

  it('mask-mode R14 deleting a picture the masks own keeps the masks record and its labels file', async () => {
    const test = await storeWithOwnedFiles();
    const before = await test.files();
    expect((await test.store.deletePictures(test.projectId, [test.owned.id])).ok).toBe(true);
    expect((await test.record()).masks?.labelsBlobKey).toBe(test.labelsKey);
    expect(await test.files()).toEqual(without(before, test.owned.blobKey));
  });

  it('textures R11 normal-reauthor R17 a picture file that will not go stops the run before its base and before the next picture', async () => {
    const test = await storeWithOwnedFiles();
    const before = await test.files();
    const progress = vi.fn();
    test.blobs.failNextWrite('storage-unavailable');
    const result = await test.store.deletePictures(test.projectId, [test.first.id, test.second.id], progress);
    expect(result).toMatchObject({ ok: false, error: { code: 'storage-unavailable' }, deleted: 1 });
    expect(progress).not.toHaveBeenCalled();
    expect(await test.files()).toEqual(before);
    const record = await test.record();
    expect(record.pictures.map((picture) => picture.id)).toEqual([test.second.id, test.owned.id]);
    expect(record.normalRecipes?.map((recipe) => recipe.pictureId)).toEqual([test.second.id]);
  });

  it('normal-reauthor R17 a base file that will not go is reported with the picture counted as deleted', async () => {
    const test = await storeWithOwnedFiles();
    const remove = test.blobs.delete.bind(test.blobs);
    test.blobs.delete = async (projectId, key) => (key === test.firstBaseKey ? storeFailure('storage-unavailable', 'no') : remove(projectId, key));
    const result = await test.store.deletePictures(test.projectId, [test.first.id, test.second.id]);
    expect(result).toMatchObject({ ok: false, error: { code: 'storage-unavailable' }, deleted: 1 });
    expect(await test.files()).toContain(test.secondBaseKey);
  });

  it('textures R9 a refused record write removes no file of that picture and keeps the count of the ones before it', async () => {
    const test = await storeWithOwnedFiles();
    const before = await test.files();
    const result = await test.store.deletePictures(test.projectId, [test.first.id, test.second.id], () => refuseNextCommit(test.database));
    expect(result).toMatchObject({ ok: false, error: { code: 'quota-exceeded' }, deleted: 1 });
    expect(await test.files()).toEqual(without(before, test.first.blobKey, test.firstBaseKey));
    const record = await test.record();
    expect(record.pictures.map((picture) => picture.id)).toEqual([test.second.id, test.owned.id]);
    expect(record.normalRecipes?.map((recipe) => recipe.pictureId)).toEqual([test.second.id]);
  });
});

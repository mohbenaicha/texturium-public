import { describe, expect, it, vi } from 'vitest';
import { NEW_MESH, storeWithOwnedFiles, without } from './projectFileFixtures';
import { blobBytes, bytes, createTestStore, refuseNextCommit, sampleNewProject, sampleNewSet } from './storeFixtures';

describe('creating and loading projects', () => {
  it('R3 a created project stores the model only, and loads back equal', async () => {
    const { store, blobs } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    expect(created.ok).toBe(true);
    if (!created.ok) return;
    const project = created.value;
    expect(project).toMatchObject({ schemaVersion: 7, id: 'id-1', name: 'Skarrik helmet', modelBlobKey: 'model.glb', setIds: [], pictures: [], slots: [] });
    expect(await blobBytes(await blobs.get('id-1', 'model.glb'))).toEqual([1, 2, 3, 4]);
    expect(await blobs.list('id-1')).toEqual(['model.glb']);
    expect(await store.loadProject('id-1')).toEqual({ ok: true, value: project });
  });

  it('R3 the name is trimmed, and a blank or 121-character name is refused with nothing stored', async () => {
    const { store, blobs } = await createTestStore();
    const trimmed = await store.createProject(sampleNewProject({ name: '  Boots  ' }));
    expect(trimmed.ok && trimmed.value.name).toBe('Boots');
    for (const name of ['', '   ', 'x'.repeat(121)]) {
      const refused = await store.createProject(sampleNewProject({ name }));
      expect(refused.ok).toBe(false);
    }
    expect((await store.listProjects())).toMatchObject({ ok: true, value: [{ id: 'id-1' }] });
    expect(await blobs.list('id-2')).toEqual([]);
  });

  it('R1 when the record cannot be saved the blobs already written are removed again', async () => {
    const { store, blobs, database } = await createTestStore();
    database.close(); // every later database call now fails
    const created = await store.createProject(sampleNewProject());
    expect(created.ok).toBe(false);
    expect(await blobs.list('id-1')).toEqual([]);
  });

  it('R1 a full disk while writing the model reports quota-exceeded and leaves no project', async () => {
    const { store, blobs } = await createTestStore();
    blobs.failNextWrite('quota-exceeded');
    const created = await store.createProject(sampleNewProject());
    expect(created.ok).toBe(false);
    if (!created.ok) expect(created.error.code).toBe('quota-exceeded');
    expect(await store.listProjects()).toEqual({ ok: true, value: [] });
    expect(await blobs.list('id-1')).toEqual([]);
  });

  it('R3 loading a project that is not there is not-found', async () => {
    const { store } = await createTestStore();
    const loaded = await store.loadProject('nope');
    expect(loaded.ok).toBe(false);
    if (!loaded.ok) expect(loaded.error.code).toBe('not-found');
  });

  it('R4 a stored project saved by a newer app is refused, and a damaged one is corrupt', async () => {
    const { store, database } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...created.value, schemaVersion: 99 }));
    const newer = await store.loadProject('id-1');
    expect(!newer.ok && newer.error.code).toBe('schema-too-new');
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...created.value, mesh: 'broken' } as never));
    const damaged = await store.loadProject('id-1');
    expect(!damaged.ok && damaged.error.code).toBe('corrupt');
  });
});

describe('listing', () => {
  it('R7 projects are listed newest change first with name, triangle count and thumbnail marker, reading no blobs', async () => {
    const { store, blobs, advance } = await createTestStore();
    await store.createProject(sampleNewProject({ name: 'First' }));
    advance(60);
    await store.createProject(sampleNewProject({ name: 'Second' }));
    advance(60);
    await store.renameProject('id-1', 'First renamed');
    await store.saveThumbnail('id-2', bytes(255, 216));
    const reads: string[] = [];
    const originalGet = blobs.get.bind(blobs);
    blobs.get = async (projectId, key) => {
      reads.push(key);
      return originalGet(projectId, key);
    };
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((entry) => [entry.id, entry.name, entry.triangleCount, entry.thumbnailKey])).toEqual([
      ['id-1', 'First renamed', 200, undefined],
      ['id-2', 'Second', 200, 'thumbnail.jpg'],
    ]);
    expect(reads).toEqual([]);
  });
});

describe('changing projects', () => {
  it('R8 rename trims, refuses blank and long names, reports unknown ids, and moves updatedAt', async () => {
    const { store, advance } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    advance(30);
    expect(await store.renameProject('id-1', '  New name ')).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadProject('id-1');
    expect(loaded.ok && loaded.value.name).toBe('New name');
    expect(loaded.ok && loaded.value.updatedAt).toBe('2026-10-18T10:00:30.000Z');
    for (const name of ['', '  ', 'y'.repeat(121)]) expect((await store.renameProject('id-1', name)).ok).toBe(false);
    const unknown = await store.renameProject('nope', 'x');
    expect(!unknown.ok && unknown.error.code).toBe('not-found');
    const again = await store.loadProject('id-1');
    expect(again.ok && again.value.name).toBe('New name');
  });

  it('R3 save writes the editable parts and sets updatedAt, but keeps set ids, pictures and the thumbnail marker the store owns', async () => {
    const { store, advance } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    const stale = created.value; // held by the app before the set, bake and thumbnail below
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveBake('set-1', bytes(7), 1024);
    await store.saveThumbnail('id-1', bytes(1));
    advance(10);
    const edit = { ...stale, generate: { ...stale.generate, prompt: 'rusty metal' }, activeSetId: 'set-1' };
    expect(await store.saveProject(edit)).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value.generate.prompt).toBe('rusty metal');
    expect(loaded.value.activeSetId).toBe('set-1');
    expect(loaded.value.setIds).toEqual(['set-1']);
    expect(loaded.value.pictures).toHaveLength(1);
    expect(loaded.value.thumbnailKey).toBe('thumbnail.jpg');
    expect(loaded.value.updatedAt).toBe('2026-10-18T10:00:10.000Z');
  });

  it('R3 saving a project that was deleted is not-found and does not bring it back', async () => {
    const { store } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    await store.deleteProjects(['id-1']);
    const saved = await store.saveProject(created.value);
    expect(!saved.ok && saved.error.code).toBe('not-found');
    expect(await store.listProjects()).toEqual({ ok: true, value: [] });
  });

  it('R3 save refuses an invalid name', async () => {
    const { store } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    expect((await store.saveProject({ ...created.value, name: ' ' })).ok).toBe(false);
  });
});

describe('replacing the model of a project (generate R17)', () => {
  const generatedMesh = { id: 'mesh-1', name: 'helmet', vertexCount: 150, triangleCount: 200, uvSource: 'generated' as const, unwrap: { options: { resolution: 1024 as const, paddingTexels: 3 }, vertsBefore: 120, vertsAfter: 150, ms: 5, library: 'xatlasjs', libraryVersion: '0.2.0' } };

  async function projectWithSetAndBake() {
    const fixture = await createTestStore();
    const created = await fixture.store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    await fixture.store.saveSet('id-1', sampleNewSet('set-1'));
    await fixture.store.saveBake('set-1', bytes(7), 1024);
    await fixture.store.saveThumbnail('id-1', bytes(1));
    await fixture.store.writeBlob('id-1', 'model-new.glb', bytes(9, 9));
    return { ...fixture, stale: created.value };
  }

  it('R17 sets the model key and mesh, clears the slots and keeps settings, set ids, pictures and the thumbnail', async () => {
    const { store, advance } = await projectWithSetAndBake();
    advance(10);
    expect(await store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: generatedMesh })).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value).toMatchObject({ modelBlobKey: 'model-new.glb', mesh: generatedMesh, setIds: ['set-1'], thumbnailKey: 'thumbnail.jpg', updatedAt: '2026-10-18T10:00:10.000Z' });
    expect(loaded.value.slots).toEqual([]);
    expect(loaded.value.pictures).toHaveLength(1);
    expect(loaded.value.generate).toEqual(sampleNewProject().generate);
  });

  it('R17 the old model and the picture files stay in storage', async () => {
    const { store, blobs } = await projectWithSetAndBake();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: generatedMesh });
    expect(await blobBytes(await blobs.get('id-1', 'model.glb'))).toEqual([1, 2, 3, 4]);
    expect(await blobBytes(await blobs.get('id-1', 'pictures/id-2.png'))).toEqual([7]);
  });

  it('R17 an unknown project is not-found and nothing is created', async () => {
    const { store } = await createTestStore();
    const result = await store.replaceProjectModel('nope', { modelBlobKey: 'model-new.glb', mesh: generatedMesh });
    expect(!result.ok && result.error.code).toBe('not-found');
    expect(await store.listProjects()).toEqual({ ok: true, value: [] });
  });

  it('R17 a stale save, held from before the replace, keeps the new model fields and still saves the settings it edited', async () => {
    const { store, stale } = await projectWithSetAndBake();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: generatedMesh });
    const edit = { ...stale, generate: { ...stale.generate, prompt: 'rusty metal' } };
    expect((await store.saveProject(edit)).ok).toBe(true);
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value).toMatchObject({ modelBlobKey: 'model-new.glb', mesh: generatedMesh });
    expect(loaded.value.generate.prompt).toBe('rusty metal');
  });

  it('R17 a save without any replace still keeps the stored pictures', async () => {
    const { store, stale } = await projectWithSetAndBake();
    expect((await store.saveProject({ ...stale, pictures: [] })).ok).toBe(true);
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    expect(loaded.value.pictures).toHaveLength(1);
  });
});

describe('thumbnails and blobs', () => {
  it('R7 a thumbnail is stored per project, sets the marker, and does not change the order of the list', async () => {
    const { store, advance } = await createTestStore();
    await store.createProject(sampleNewProject({ name: 'A' }));
    advance(5);
    await store.createProject(sampleNewProject({ name: 'B' }));
    advance(5);
    expect(await store.saveThumbnail('id-1', bytes(9, 9, 9))).toEqual({ ok: true, value: undefined });
    expect(await blobBytes(await store.loadThumbnail('id-1'))).toEqual([9, 9, 9]);
    expect(await store.loadThumbnail('id-2')).toBeNull();
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual(['id-2', 'id-1']);
    const missing = await store.saveThumbnail('nope', bytes(1));
    expect(!missing.ok && missing.error.code).toBe('not-found');
  });

  it('R10 blobs are read and written by project and key; unsafe keys are refused', async () => {
    const { store } = await createTestStore();
    await store.createProject(sampleNewProject());
    expect(await store.writeBlob('id-1', 'refs/ref-1.png', bytes(5))).toEqual({ ok: true, value: undefined });
    expect(await blobBytes(await store.readBlob('id-1', 'refs/ref-1.png'))).toEqual([5]);
    expect(await store.readBlob('id-1', 'refs/other.png')).toBeNull();
    const refused = await store.writeBlob('id-1', '../x', bytes(1));
    expect(!refused.ok && refused.error.code).toBe('corrupt');
  });
});

describe('deleting', () => {
  it('R8 deleting removes the records, sets, tiles, thumbnail and every blob, and leaves other projects whole', async () => {
    const { store, blobs, database } = await createTestStore();
    await store.createProject(sampleNewProject({ name: 'Doomed' }));
    await store.createProject(sampleNewProject({ name: 'Kept' }));
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.writeBlob('id-1', 'sets/set-1/returned.png', bytes(3));
    await store.saveBrushTiles('set-1', [{ layerIndex: 0, tx: 0, ty: 0, size: 64, halfFloats: new Uint16Array(4096).fill(5) }]);
    await store.saveThumbnail('id-1', bytes(1));
    await store.saveSet('id-2', sampleNewSet('set-2'));
    expect(await store.deleteProjects(['id-1'])).toEqual({ ok: true, value: undefined });
    expect(await blobs.list('id-1')).toEqual([]);
    const left = await database.run(['projects', 'sets', 'brushTiles', 'thumbnails'], 'readonly', async (tx) => ({
      projects: (await tx.listProjectsNewestFirst()).map((record) => record.id),
      setsOfDoomed: (await tx.listSetsOfProject('id-1')).length,
      tilesOfDoomed: (await tx.listTilesOfSet('set-1')).length,
      thumbnail: await tx.get('thumbnails', 'id-1'),
      keptSets: (await tx.listSetsOfProject('id-2')).length,
    }));
    expect(left).toEqual({ ok: true, value: { projects: ['id-2'], setsOfDoomed: 0, tilesOfDoomed: 0, thumbnail: undefined, keptSets: 1 } });
    expect((await blobs.list('id-2')).length).toBeGreaterThan(0);
  });

  it('R8 batch delete reports progress after each project, and unknown ids are skipped', async () => {
    const { store } = await createTestStore();
    for (const name of ['A', 'B', 'C']) await store.createProject(sampleNewProject({ name }));
    const progress: [number, number][] = [];
    const result = await store.deleteProjects(['id-1', 'nope', 'id-3'], (done, total) => progress.push([done, total]));
    expect(result).toEqual({ ok: true, value: undefined });
    expect(progress).toEqual([[1, 3], [2, 3], [3, 3]]);
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual(['id-2']);
  });

  it('R8 when the files cannot be removed the project stays listed so the delete can be tried again', async () => {
    const { store, blobs } = await createTestStore();
    await store.createProject(sampleNewProject());
    blobs.failNextWrite('storage-unavailable');
    const failed = await store.deleteProjects(['id-1']);
    expect(failed.ok).toBe(false);
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual(['id-1']);
    expect(await store.deleteProjects(['id-1'])).toEqual({ ok: true, value: undefined });
    expect(await store.listProjects()).toEqual({ ok: true, value: [] });
  });
});

// P4-S0: which files a model replacement removes (the file knowledge P4-S1 gathers in one table).
describe('what replacing the model removes from a project with every kind of file (mask-mode R26, normal-reauthor R18)', () => {
  const reunwrap = { modelBlobKey: 'model-new.glb', mesh: NEW_MESH };

  async function ready() {
    const test = await storeWithOwnedFiles();
    await test.store.writeBlob(test.projectId, 'model-new.glb', bytes(9));
    return { ...test, before: await test.files(), stored: await test.record() };
  }

  it('mask-mode R26 normal-reauthor R18 new UVs remove the labels, then each base, then the replaced edit, and the masks and recipes fields; every other file stays', async () => {
    const test = await ready();
    const remove = vi.spyOn(test.blobs, 'delete');
    expect(await test.store.replaceProjectModel(test.projectId, reunwrap)).toEqual({ ok: true, value: undefined });
    const removed = [test.labelsKey, test.firstBaseKey, test.secondBaseKey, 'model-edit-1.glb'];
    expect(remove.mock.calls.map(([, key]) => key)).toEqual(removed);
    expect(await test.files()).toEqual(without(test.before, ...removed));
    const record = await test.record();
    expect(['masks' in record, 'normalRecipes' in record]).toEqual([false, false]);
    expect(record.pictures).toEqual(test.stored.pictures);
    expect(record.originalModelBlobKey).toBe('model.glb');
  });

  it('mask-mode R26 a replacement that keeps the slots removes only the replaced edit and keeps the masks and recipes', async () => {
    const test = await ready();
    expect((await test.store.replaceProjectModel(test.projectId, { ...reunwrap, slots: 'keep' })).ok).toBe(true);
    expect(await test.files()).toEqual(without(test.before, 'model-edit-1.glb'));
    const record = await test.record();
    expect([record.masks, record.normalRecipes, record.slots]).toEqual([test.stored.masks, test.stored.normalRecipes, test.stored.slots]);
  });

  it('mask-mode R26 normal-reauthor R18 a file that will not go does not fail the replacement and the others are still removed', async () => {
    const test = await ready();
    test.blobs.failNextWrite('storage-unavailable'); // the first delete: the labels file
    expect(await test.store.replaceProjectModel(test.projectId, reunwrap)).toEqual({ ok: true, value: undefined });
    expect(await test.files()).toEqual(without(test.before, test.firstBaseKey, test.secondBaseKey, 'model-edit-1.glb'));
    expect('masks' in (await test.record())).toBe(false);
  });

  it('mask-mode R26 normal-reauthor R18 a refused record write removes no file and changes nothing', async () => {
    const test = await ready();
    refuseNextCommit(test.database);
    const result = await test.store.replaceProjectModel(test.projectId, reunwrap);
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(await test.files()).toEqual(test.before);
    expect(await test.record()).toEqual(test.stored);
  });
});

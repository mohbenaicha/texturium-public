import { bakeSetId } from '../projectFixtures';
import { describe, expect, it } from 'vitest';
import { blobBytes, brushTile, bytes, createTestStore, neutralTile, sampleNewProject, sampleNewSet } from './storeFixtures';

async function storeWithProject() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return test;
}

describe('saving and loading sets', () => {
  it('R4 a saved set loads back with the same layer values, cameras, atlas, selection and returned image, and joins the project', async () => {
    const { store } = await storeWithProject();
    const input = sampleNewSet('set-1', { enhancedPrompt: 'much richer prompt' });
    expect(await store.saveSet('id-1', input)).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadSet('set-1');
    expect(loaded).toEqual({ ok: true, value: { ...input, schemaVersion: 3, projectId: 'id-1' } });
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual(['set-1']);
  });

  it('R4 saving the same set again replaces it without listing it twice, and a second set is added after it', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveSet('id-1', sampleNewSet('set-1', { layerValues: { v: [0.1, 0.1, 0.1, 0.1, 0.1, 0.1] } }));
    await store.saveSet('id-1', sampleNewSet('set-2'));
    const loaded = await store.loadSet('set-1');
    expect(loaded.ok && loaded.value.layerValues.v[0]).toBe(0.1);
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual(['set-1', 'set-2']);
  });

  it('R4 a set of an unknown project is not-found, and loading an unknown set is not-found', async () => {
    const { store } = await storeWithProject();
    const saved = await store.saveSet('nope', sampleNewSet('set-1'));
    expect(!saved.ok && saved.error.code).toBe('not-found');
    const loaded = await store.loadSet('set-1');
    expect(!loaded.ok && loaded.error.code).toBe('not-found');
  });

  it('R4 saving a set moves the project to the top of the list', async () => {
    const { store, advance } = await storeWithProject();
    await store.createProject(sampleNewProject({ name: 'Later' }));
    advance(60);
    await store.saveSet('id-1', sampleNewSet('set-1'));
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual(['id-1', 'id-2']);
  });

  it('R4 a set saved by a newer app is refused when loaded', async () => {
    const { store, database } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await database.run(['sets'], 'readwrite', (tx) => tx.put('sets', { id: 'set-1', projectId: 'id-1', schemaVersion: 99 }));
    const loaded = await store.loadSet('set-1');
    expect(!loaded.ok && loaded.error.code).toBe('schema-too-new');
  });
});

describe('saving layer values only (P15)', () => {
  const NEW_VALUES = { v: [0.9, 0.8, 0.7, 0.6, 0.5, 0.4] };

  it('R4 changes the layer values and keeps every other field of the set', async () => {
    const { store } = await storeWithProject();
    const input = sampleNewSet('set-1', { enhancedPrompt: 'richer' });
    await store.saveSet('id-1', input);
    expect(await store.saveLayerValues('set-1', NEW_VALUES)).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadSet('set-1');
    expect(loaded).toEqual({ ok: true, value: { ...input, schemaVersion: 3, projectId: 'id-1', layerValues: NEW_VALUES } });
  });

  it('R4 a layer write after a bake leaves the bake and the ready status intact', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1', { status: 'needs-rebake' }));
    await store.saveBake('set-1', bytes(4), 1024);
    await store.saveLayerValues('set-1', NEW_VALUES);
    const loaded = await store.loadSet('set-1');
    expect(loaded.ok && loaded.value.status).toBe('ready');
    expect(loaded.ok && loaded.value.baked).toMatchObject({ sizePx: 1024 });
    expect(loaded.ok && loaded.value.layerValues).toEqual(NEW_VALUES);
  });

  it('R4 a layer write after a rebake mark keeps the needs-rebake status', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.markSetsNeedRebake('id-1');
    await store.saveLayerValues('set-1', NEW_VALUES);
    const loaded = await store.loadSet('set-1');
    expect(loaded.ok && loaded.value.status).toBe('needs-rebake');
  });

  it('R4 leaves the brush tiles alone', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveBrushTiles('set-1', [brushTile(0, 1, 2, 0x3000)]);
    await store.saveLayerValues('set-1', NEW_VALUES);
    const tiles = await store.loadBrushTiles('set-1');
    expect(tiles.ok && tiles.value).toHaveLength(1);
  });

  it('R4 an unknown set is not-found, and values that are not six numbers in 0 to 1 are corrupt and change nothing', async () => {
    const { store } = await storeWithProject();
    const unknown = await store.saveLayerValues('nope', NEW_VALUES);
    expect(!unknown.ok && unknown.error.code).toBe('not-found');
    await store.saveSet('id-1', sampleNewSet('set-1'));
    for (const bad of [{ v: [0.5] }, { v: [0.1, 0.1, 0.1, 0.1, 0.1, 2] }, { v: [0.1, 0.1, 0.1, 0.1, 0.1, Number.NaN] }]) {
      const refused = await store.saveLayerValues('set-1', bad);
      expect(!refused.ok && refused.error.code).toBe('corrupt');
    }
    const loaded = await store.loadSet('set-1');
    expect(loaded.ok && loaded.value.layerValues).toEqual(sampleNewSet('set-1').layerValues);
  });
});

describe('brush tiles', () => {
  it('R4 tiles load back with the same half floats; saving only changed tiles keeps the others', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveBrushTiles('set-1', [brushTile(0, 1, 1, 100), brushTile(2, 0, 3, 200)]);
    await store.saveBrushTiles('set-1', [brushTile(0, 1, 1, 300)]);
    const loaded = await store.loadBrushTiles('set-1');
    expect(loaded.ok).toBe(true);
    if (!loaded.ok) return;
    const byKey = new Map(loaded.value.map((tile) => [`${tile.layerIndex}/${tile.tx}/${tile.ty}`, tile]));
    expect(byKey.size).toBe(2);
    expect(byKey.get('0/1/1')?.halfFloats[0]).toBe(300);
    expect(byKey.get('2/0/3')?.halfFloats[4095]).toBe(200);
    expect(byKey.get('0/1/1')).not.toHaveProperty('setId');
    expect(byKey.get('0/1/1')?.halfFloats).toBeInstanceOf(Uint16Array);
  });

  it('R4 a tile whose values all differ loads back value for value', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    const halfFloats = Uint16Array.from({ length: 64 * 64 }, (_, index) => (index * 7 + 11) % 65536);
    await store.saveBrushTiles('set-1', [{ layerIndex: 3, tx: 5, ty: 6, size: 64, halfFloats }]);
    const loaded = await store.loadBrushTiles('set-1');
    expect(loaded.ok && loaded.value).toHaveLength(1);
    expect(loaded.ok && Array.from(loaded.value[0]!.halfFloats)).toEqual(Array.from(halfFloats));
  });

  it('R4 a neutral tile (every value 1.0) removes the stored tile instead of being stored', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveBrushTiles('set-1', [brushTile(1, 2, 2, 100), brushTile(1, 3, 3, 100)]);
    await store.saveBrushTiles('set-1', [neutralTile(1, 2, 2), neutralTile(4, 9, 9)]);
    const loaded = await store.loadBrushTiles('set-1');
    expect(loaded.ok && loaded.value.map((tile) => [tile.layerIndex, tile.tx, tile.ty])).toEqual([[1, 3, 3]]);
  });

  it('R4 tiles of different sets stay apart, and a set with no tiles has an empty list', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveSet('id-1', sampleNewSet('set-2'));
    await store.saveBrushTiles('set-1', [brushTile(0, 0, 0, 100)]);
    expect(await store.loadBrushTiles('set-2')).toEqual({ ok: true, value: [] });
    const first = await store.loadBrushTiles('set-1');
    expect(first.ok && first.value.length).toBe(1);
  });

  it('R4 a tile that is the wrong size, layer or position is refused and nothing from that call is stored', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    const bad = [
      { ...brushTile(0, 0, 0, 5), halfFloats: new Uint16Array(10) },
      brushTile(6, 0, 0, 5),
      brushTile(0, -1, 0, 5),
      brushTile(0, 1.5, 0, 5),
    ];
    for (const tile of bad) {
      const result = await store.saveBrushTiles('set-1', [brushTile(5, 5, 5, 9), tile]);
      expect(!result.ok && result.error.code).toBe('corrupt');
    }
    expect(await store.loadBrushTiles('set-1')).toEqual({ ok: true, value: [] });
  });

  it('R4 tiles for an unknown set are not-found', async () => {
    const { store } = await storeWithProject();
    const result = await store.saveBrushTiles('nope', [brushTile(0, 0, 0, 5)]);
    expect(!result.ok && result.error.code).toBe('not-found');
  });
});

describe('deleting a set', () => {
  it('R3 removes the set, its tiles and its files, keeps the pictures baked from it (textures R14), and leaves other sets alone', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveSet('id-1', sampleNewSet('set-2'));
    await store.writeBlob('id-1', 'sets/set-1/returned.png', bytes(1));
    await store.writeBlob('id-1', 'sets/set-2/returned.png', bytes(2));
    await store.saveBrushTiles('set-1', [brushTile(0, 0, 0, 5)]);
    await store.saveBrushTiles('set-2', [brushTile(0, 0, 0, 5)]);
    await store.saveBake('set-1', bytes(9), 1024);
    await store.saveBake('set-2', bytes(8), 1024);
    const project = await store.loadProject('id-1');
    if (!project.ok) throw new Error('load failed');
    await store.saveProject({ ...project.value, activeSetId: 'set-1' });

    expect(await store.deleteSet('set-1')).toEqual({ ok: true, value: undefined });

    const after = await store.loadProject('id-1');
    expect(after.ok && after.value.setIds).toEqual(['set-2']);
    expect(after.ok && after.value.activeSetId).toBeUndefined();
    expect(after.ok && after.value.pictures.map((picture) => bakeSetId(picture))).toEqual(['set-1', 'set-2']);
    expect(after.ok && (await blobs.list('id-1', 'pictures/')).length).toBe(2);
    expect((await store.loadSet('set-1')).ok).toBe(false);
    expect(await store.loadBrushTiles('set-1')).toEqual({ ok: true, value: [] });
    expect(await blobs.list('id-1', 'sets/set-1/')).toEqual([]);
    expect(await blobs.list('id-1', 'sets/set-2/')).toEqual(['sets/set-2/returned.png']);
    const other = await store.loadBrushTiles('set-2');
    expect(other.ok && other.value.length).toBe(1);
  });

  it('R3 when the set\'s files cannot be listed, deleteSet returns the failure and keeps the whole set', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    blobs.list = async () => {
      throw new DOMException('denied', 'NotAllowedError');
    };
    const deleted = await store.deleteSet('set-1');
    expect(!deleted.ok && deleted.error.code).toBe('storage-unavailable');
    expect((await store.loadSet('set-1')).ok).toBe(true);
  });

  it('R3 when a set file will not go, deleteSet returns the failure and keeps the record, its tiles and its listing', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.writeBlob('id-1', 'sets/set-1/images/0', bytes(1));
    await store.saveBrushTiles('set-1', [brushTile(0, 0, 0, 5)]);
    blobs.failNextWrite('quota-exceeded');
    const deleted = await store.deleteSet('set-1');
    expect(!deleted.ok && deleted.error.code).toBe('quota-exceeded');
    expect((await store.loadSet('set-1')).ok).toBe(true);
    const tiles = await store.loadBrushTiles('set-1');
    expect(tiles.ok && tiles.value).toHaveLength(1);
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual(['set-1']);
  });

  it('R3 deleting a set that is not there succeeds', async () => {
    const { store } = await storeWithProject();
    expect(await store.deleteSet('nope')).toEqual({ ok: true, value: undefined });
  });

  // mode R35: a set record lost while the project still lists its id (and a picture baked from it)
  async function withDanglingSet() {
    const test = await storeWithProject();
    await test.store.saveSet('id-1', sampleNewSet('set-1'));
    await test.store.saveSet('id-1', sampleNewSet('set-2'));
    await test.store.saveBake('set-1', bytes(9), 1024);
    await test.database.run(['sets'], 'readwrite', (tx) => tx.remove('sets', 'set-1'));
    return test;
  }

  it('R35 deleteSet with the project id removes an id that the project lists, when the record is missing, and keeps the picture baked from it', async () => {
    const { store } = await withDanglingSet();
    expect(await store.deleteSet('set-1', 'id-1')).toEqual({ ok: true, value: undefined });
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual(['set-2']);
    expect(project.ok && project.value.pictures.map((picture) => bakeSetId(picture))).toEqual(['set-1']);
  });

  it('R35 with a project id, a set that belongs to another project is left whole and only the id leaves the listing project', async () => {
    const { store, blobs, database } = await storeWithProject();
    const other = await store.createProject(sampleNewProject());
    if (!other.ok) throw new Error('create failed');
    await store.saveSet('id-2', sampleNewSet('set-x'));
    await database.run(['projects'], 'readwrite', async (tx) => {
      const project = await tx.get('projects', 'id-1');
      await tx.put('projects', { ...project!, setIds: [...project!.setIds, 'set-x'] }); // id-1 wrongly lists the set of id-2
    });
    await store.writeBlob('id-2', 'sets/set-x/returned.png', bytes(1));
    expect(await store.deleteSet('set-x', 'id-1')).toEqual({ ok: true, value: undefined });
    expect((await store.loadSet('set-x')).ok).toBe(true);
    expect(await blobs.list('id-2', 'sets/set-x/')).toEqual(['sets/set-x/returned.png']);
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).not.toContain('set-x');
    const owner = await store.loadProject('id-2');
    expect(owner.ok && owner.value.setIds).toContain('set-x');
  });

  it('R35 a missing record keeps the files of an id that the project does not list', async () => {
    const { store, blobs } = await withDanglingSet();
    await store.writeBlob('id-1', 'sets/set-9/returned.png', bytes(1));
    expect(await store.deleteSet('set-9', 'id-1')).toEqual({ ok: true, value: undefined });
    expect(await blobs.list('id-1', 'sets/set-9/')).toEqual(['sets/set-9/returned.png']);
  });

  it('R35 a missing record without the project id, for an unknown project, or for an id the project does not list changes nothing', async () => {
    const { store } = await withDanglingSet();
    expect(await store.deleteSet('set-1')).toEqual({ ok: true, value: undefined });
    expect(await store.deleteSet('set-1', 'no-such-project')).toEqual({ ok: true, value: undefined });
    expect(await store.deleteSet('set-9', 'id-1')).toEqual({ ok: true, value: undefined });
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual(['set-1', 'set-2']);
  });
});

describe('sweeping set folders that have no record (custom R20)', () => {
  async function withStrayFolders() {
    const test = await storeWithProject();
    await test.store.saveSet('id-1', sampleNewSet('set-1'));
    await test.store.writeBlob('id-1', 'sets/set-1/images/0', bytes(1));
    await test.store.writeBlob('id-1', 'sets/set-8/images/0', bytes(2));
    await test.store.writeBlob('id-1', 'sets/set-9/images/0', bytes(3));
    await test.store.writeBlob('id-1', 'sets/set-9/images/1', bytes(4));
    await test.store.writeBlob('id-1', 'pictures/keep.png', bytes(5));
    return test;
  }

  it('custom R20 removes every file of a set folder without a record and keeps saved sets and other files', async () => {
    const { store, blobs } = await withStrayFolders();
    expect(await store.sweepOrphanSetFiles('id-1')).toEqual({ ok: true, value: { deleted: 3 } });
    expect(await blobs.list('id-1', 'sets/')).toEqual(['sets/set-1/images/0']);
    expect(await blobs.list('id-1', 'pictures/')).toEqual(['pictures/keep.png']);
  });

  it('custom R20 with a set id only that folder is swept, and only when it has no record', async () => {
    const { store, blobs } = await withStrayFolders();
    expect(await store.sweepOrphanSetFiles('id-1', 'set-9')).toEqual({ ok: true, value: { deleted: 2 } });
    expect(await store.sweepOrphanSetFiles('id-1', 'set-1')).toEqual({ ok: true, value: { deleted: 0 } });
    expect((await blobs.list('id-1', 'sets/')).sort()).toEqual(['sets/set-1/images/0', 'sets/set-8/images/0']);
  });

  it('custom R20 an unknown project is not-found', async () => {
    const { store } = await storeWithProject();
    expect(await store.sweepOrphanSetFiles('no-such-project')).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });
});

describe('bakes and the rebake flag', () => {
  it('textures R12 a bake stores the picture, marks the set baked and adds a picture to the project each time', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1', { status: 'needs-rebake' }));
    const saved = await store.saveBake('set-1', bytes(4, 4), 2048);
    expect(saved).toMatchObject({ ok: true, value: { id: 'id-2', channel: 'albedo', blobKey: 'pictures/id-2.png', width: 2048, height: 2048, origin: { kind: 'bake', setId: 'set-1' } } });
    expect(await blobBytes(await blobs.get('id-1', 'pictures/id-2.png'))).toEqual([4, 4]);
    const set = await store.loadSet('set-1');
    expect(set.ok && set.value.status).toBe('ready');
    expect(set.ok && set.value.baked).toMatchObject({ sizePx: 2048 });
    await store.saveBake('set-1', bytes(5), 1024);
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.pictures.map((picture) => picture.width)).toEqual([2048, 1024]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual(['pictures/id-2.png', 'pictures/id-3.png']); // the first bake's file stays
  });

  it('textures R12 a bake whose records cannot be committed keeps the previous picture file and leaves no new file behind', async () => {
    const { store, blobs, database } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveBake('set-1', bytes(1), 1024);
    const before = await blobs.list('id-1', 'pictures/');
    const put = blobs.put.bind(blobs);
    blobs.put = async (projectId, key, blob) => {
      const written = await put(projectId, key, blob);
      await database.run(['sets'], 'readwrite', (tx) => tx.remove('sets', 'set-1')); // the set vanishes while the file is being written
      return written;
    };
    const failed = await store.saveBake('set-1', bytes(2), 2048);
    expect(!failed.ok && failed.error.code).toBe('not-found');
    expect(await blobs.list('id-1', 'pictures/')).toEqual(before);
    expect(await blobBytes(await blobs.get('id-1', before[0]!))).toEqual([1]);
  });

  it('textures R12 two bakes saved at the same time leave two pictures, each with its own file and size', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await Promise.all([store.saveBake('set-1', bytes(1), 1024), store.saveBake('set-1', bytes(2), 2048)]);
    const set = await store.loadSet('set-1');
    if (!set.ok || !set.value.baked) throw new Error('no bake stored');
    const project = await store.loadProject('id-1');
    const pictures = project.ok ? project.value.pictures : [];
    expect(pictures.map((picture) => picture.width).sort()).toEqual([1024, 2048]);
    expect(await blobs.list('id-1', 'pictures/')).toHaveLength(2);
    for (const picture of pictures) expect(await blobBytes(await blobs.get('id-1', picture.blobKey))).toEqual(picture.width === 1024 ? [1] : [2]);
  });

  it('R3 a bake that finishes after its project was deleted leaves no file behind', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    const put = blobs.put.bind(blobs);
    blobs.put = async (projectId, key, blob) => {
      const written = await put(projectId, key, blob);
      await store.deleteProjects(['id-1']);
      await put(projectId, key, blob); // the writer is still going when the project is deleted
      return written;
    };
    const late = await store.saveBake('set-1', bytes(1), 1024);
    expect(late.ok).toBe(false);
    expect(await blobs.list('id-1')).toEqual([]);
  });

  it('R3 a set id with a separator or dot segment is refused, so one set can never own another set\'s files', async () => {
    const { store, blobs } = await storeWithProject();
    for (const id of ['s/child', '..', '.', '']) {
      const refused = await store.saveSet('id-1', sampleNewSet(id));
      expect(!refused.ok && refused.error.code, JSON.stringify(id)).toBe('corrupt');
    }
    await store.saveSet('id-1', sampleNewSet('s'));
    await store.saveBake('s', bytes(1), 1024);
    expect(await blobs.list('id-1', 'pictures/')).toHaveLength(1);
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.setIds).toEqual(['s']);
  });

  it('R3 a bake of an unknown set is not-found and a full disk leaves the set as it was', async () => {
    const { store, blobs } = await storeWithProject();
    const unknown = await store.saveBake('nope', bytes(1), 1024);
    expect(!unknown.ok && unknown.error.code).toBe('not-found');
    await store.saveSet('id-1', sampleNewSet('set-1'));
    blobs.failNextWrite('quota-exceeded');
    const full = await store.saveBake('set-1', bytes(1), 1024);
    expect(!full.ok && full.error.code).toBe('quota-exceeded');
    const set = await store.loadSet('set-1');
    expect(set.ok && set.value.baked).toBeUndefined();
  });

  it('textures R12 a full disk during a second bake keeps the first picture file and record', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveBake('set-1', bytes(1), 1024);
    blobs.failNextWrite('quota-exceeded');
    const full = await store.saveBake('set-1', bytes(2), 2048);
    expect(!full.ok && full.error.code).toBe('quota-exceeded');
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.pictures.map((picture) => picture.width)).toEqual([1024]);
    expect(await blobBytes(await blobs.get('id-1', 'pictures/id-2.png'))).toEqual([1]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual(['pictures/id-2.png']);
  });

  it('R3 markSetsNeedRebake flags every set of that project only', async () => {
    const { store } = await storeWithProject();
    await store.createProject(sampleNewProject({ name: 'Other' }));
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveSet('id-1', sampleNewSet('set-2'));
    await store.saveSet('id-2', sampleNewSet('set-3'));
    expect(await store.markSetsNeedRebake('id-1')).toEqual({ ok: true, value: undefined });
    const statuses: string[] = [];
    for (const id of ['set-1', 'set-2', 'set-3']) {
      const set = await store.loadSet(id);
      if (set.ok) statuses.push(set.value.status);
    }
    expect(statuses).toEqual(['needs-rebake', 'needs-rebake', 'ready']);
  });

  it('R3 marking sets for rebake moves the project to the top of the list', async () => {
    const { store, advance } = await storeWithProject();
    await store.createProject(sampleNewProject({ name: 'Later' }));
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveSet('id-2', sampleNewSet('set-2'));
    advance(120);
    await store.markSetsNeedRebake('id-1');
    const listed = await store.listProjects();
    expect(listed.ok && listed.value.map((entry) => entry.id)).toEqual(['id-1', 'id-2']);
  });

});

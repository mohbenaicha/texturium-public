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
    expect(loaded).toEqual({ ok: true, value: { ...input, schemaVersion: 1, projectId: 'id-1' } });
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
  it('R3 removes the set, its tiles, its files and its baked texture, and leaves other sets alone', async () => {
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
    expect(after.ok && after.value.textures.filter((texture) => texture.source === 'baked').map((texture) => texture.setId)).toEqual(['set-2']);
    expect((await store.loadSet('set-1')).ok).toBe(false);
    expect(await store.loadBrushTiles('set-1')).toEqual({ ok: true, value: [] });
    expect(await blobs.list('id-1', 'sets/set-1/')).toEqual([]);
    expect(await blobs.list('id-1', 'sets/set-2/')).toEqual(['sets/set-2/bake.png', 'sets/set-2/returned.png']);
    const other = await store.loadBrushTiles('set-2');
    expect(other.ok && other.value.length).toBe(1);
  });

  it('R3 deleting a set that is not there succeeds', async () => {
    const { store } = await storeWithProject();
    expect(await store.deleteSet('nope')).toEqual({ ok: true, value: undefined });
  });
});

describe('bakes and the rebake flag', () => {
  it('R3 a bake stores the picture, marks the set baked and adds one baked texture to the project', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1', { status: 'needs-rebake' }));
    const saved = await store.saveBake('set-1', bytes(4, 4), 2048);
    expect(saved).toEqual({
      ok: true,
      value: { materialName: '', channel: 'albedo', blobKey: 'sets/set-1/bake.png', width: 2048, height: 2048, colorSpace: 'srgb', source: 'baked', setId: 'set-1' },
    });
    expect(await blobBytes(await blobs.get('id-1', 'sets/set-1/bake.png'))).toEqual([4, 4]);
    const set = await store.loadSet('set-1');
    expect(set.ok && set.value.status).toBe('ready');
    expect(set.ok && set.value.baked).toMatchObject({ textureKey: 'sets/set-1/bake.png', sizePx: 2048 });
    await store.saveBake('set-1', bytes(5), 1024);
    const project = await store.loadProject('id-1');
    const baked = project.ok ? project.value.textures.filter((texture) => texture.source === 'baked') : [];
    expect(baked).toHaveLength(1);
    expect(baked[0]?.width).toBe(1024);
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

  it('R3 clearBakes removes every bake texture and file of the project and the baked marker of its sets', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewSet('set-1'));
    await store.saveSet('id-1', sampleNewSet('set-2'));
    await store.saveBake('set-1', bytes(1), 1024);
    await store.saveBake('set-2', bytes(2), 1024);
    expect(await store.clearBakes('id-1')).toEqual({ ok: true, value: undefined });
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.textures.map((texture) => texture.source)).toEqual(['file', 'file']);
    expect(await blobs.list('id-1', 'sets/')).toEqual([]);
    const set = await store.loadSet('set-1');
    expect(set.ok && set.value.baked).toBeUndefined();
  });
});

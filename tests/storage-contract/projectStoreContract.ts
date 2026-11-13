import { describe, expect, it } from 'vitest';
import type { BrushTileRecord } from '../../src/projection/engine';
import { StoreAbort, storeFailure, type BlobStore } from '../../src/projects';
import type { ProjectsDatabase } from '../../src/projects/storage/indexedDbRecords';
import { createBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import { blobBytes, bytes, sampleNewProject, sampleNewSet } from '../projects/store/storeFixtures';

export interface ContractBackend {
  database: ProjectsDatabase;
  blobs: BlobStore;
}

const tileOf = (layerIndex: number, tx: number, ty: number, fill: number): BrushTileRecord => ({ layerIndex, tx, ty, size: 64, halfFloats: new Uint16Array(64 * 64).fill(fill) });
const ALL = ['projects', 'sets', 'brushTiles', 'thumbnails', 'settings'] as never;

interface Setup {
  store: ProjectStore;
  backend: ContractBackend;
  advance(seconds: number): void;
}

/** What a backend must do so the project store above it behaves the same (storage-backends R4, R16): run once per backend. */
export function describeProjectStoreContract(name: string, openBackend: () => Promise<ContractBackend>): void {
  async function setup(): Promise<Setup> {
    const backend = await openBackend();
    let counter = 0;
    let time = Date.parse('2026-10-18T10:00:00.000Z');
    const store = createBrowserProjectStore({ ...backend, newId: () => `id-${++counter}`, now: () => new Date(time) });
    return { store, backend, advance: (seconds) => void (time += seconds * 1000) };
  }
  const created = async (parts: Setup, projectName: string): Promise<string> => {
    const result = await parts.store.createProject(sampleNewProject({ name: projectName }));
    if (!result.ok) throw new Error(result.error.message);
    return result.value.id;
  };

  describe(`${name}: project store contract`, () => {
    it('R4 a created project loads back equal, with its model file stored under its blob key', async () => {
      const parts = await setup();
      const result = await parts.store.createProject(sampleNewProject());
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(await parts.store.loadProject(result.value.id)).toEqual({ ok: true, value: result.value });
      expect(await blobBytes(await parts.store.readBlob(result.value.id, result.value.modelBlobKey))).toEqual([1, 2, 3, 4]);
    });

    it('R4 projects list newest change first, and a rename trims the name and moves the project to the top', async () => {
      const parts = await setup();
      const first = await created(parts, 'First');
      parts.advance(10);
      const second = await created(parts, 'Second');
      parts.advance(10);
      const third = await created(parts, 'Third');
      const before = await parts.store.listProjects();
      expect(before.ok && before.value.map((row) => row.id)).toEqual([third, second, first]);
      parts.advance(10);
      expect((await parts.store.renameProject(first, '  Renamed  ')).ok).toBe(true);
      const after = await parts.store.listProjects();
      expect(after.ok && after.value.map((row) => [row.id, row.name])).toEqual([[first, 'Renamed'], [third, 'Third'], [second, 'Second']]);
      expect(await parts.store.renameProject('nope', 'x')).toMatchObject({ ok: false, error: { code: 'not-found' } });
    });

    it('R4 projects changed at the same instant list by id, largest first', async () => {
      const parts = await setup();
      const ids = [await created(parts, 'A'), await created(parts, 'B'), await created(parts, 'C')];
      const listed = await parts.store.listProjects();
      expect(listed.ok && listed.value.map((row) => row.id)).toEqual([...ids].sort().reverse());
    });

    it('R4 a thumbnail is kept per project, and a project without one has none', async () => {
      const parts = await setup();
      const withThumbnail = await created(parts, 'With');
      const without = await created(parts, 'Without');
      expect((await parts.store.saveThumbnail(withThumbnail, new Blob([Uint8Array.from([9, 8, 7])], { type: 'image/jpeg' }))).ok).toBe(true);
      expect(await blobBytes(await parts.store.loadThumbnail(withThumbnail))).toEqual([9, 8, 7]);
      expect(await parts.store.loadThumbnail(without)).toBeNull();
    });

    it('R4 app settings are patched field by field and survive a reload of the store', async () => {
      const parts = await setup();
      expect((await parts.store.saveAppSettings({ lastOpenProjectId: 'p-9' })).ok).toBe(true);
      expect((await parts.store.saveAppSettings({ viewport: { zoom: 2 } })).ok).toBe(true);
      const settings = await parts.store.loadAppSettings();
      expect(settings.lastOpenProjectId).toBe('p-9');
      expect(settings.viewport).toEqual({ zoom: 2 });
    });

    it('R4 blobs are written, read, listed by prefix and deleted per project; deleting an absent one succeeds', async () => {
      const parts = await setup();
      const id = await created(parts, 'Blobs');
      await parts.store.writeBlob(id, 'pictures/a.png', bytes(1));
      await parts.store.writeBlob(id, 'pictures/b.png', bytes(2, 2));
      expect(await blobBytes(await parts.store.readBlob(id, 'pictures/b.png'))).toEqual([2, 2]);
      expect(await parts.backend.blobs.list(id, 'pictures/')).toEqual(['pictures/a.png', 'pictures/b.png']);
      expect((await parts.store.deleteBlob(id, 'pictures/a.png')).ok).toBe(true);
      expect((await parts.store.deleteBlob(id, 'pictures/a.png')).ok).toBe(true);
      expect(await parts.store.readBlob(id, 'pictures/a.png')).toBeNull();
      expect(await parts.store.readBlob(id, '../escape')).toBeNull();
    });

    it('R4 the sets of a project load back by id, a deleted set is gone, and another project is untouched', async () => {
      const parts = await setup();
      const mine = await created(parts, 'Mine');
      const other = await created(parts, 'Other');
      expect((await parts.store.saveSet(mine, sampleNewSet('set-a'))).ok).toBe(true);
      expect((await parts.store.saveSet(other, sampleNewSet('set-b'))).ok).toBe(true);
      const loaded = await parts.store.loadSet('set-a');
      expect(loaded.ok && loaded.value.projectId).toBe(mine);
      expect((await parts.store.deleteSet('set-a')).ok).toBe(true);
      expect(await parts.store.loadSet('set-a')).toMatchObject({ ok: false, error: { code: 'not-found' } });
      expect((await parts.store.loadSet('set-b')).ok).toBe(true);
    });

    it('R4 brush tiles of a set come back with their half floats in layer, tx, ty order, and a neutral tile removes the stored one', async () => {
      const parts = await setup();
      const id = await created(parts, 'Tiles');
      await parts.store.saveSet(id, sampleNewSet('set-a'));
      await parts.store.saveSet(id, sampleNewSet('set-b'));
      expect((await parts.store.saveBrushTiles('set-a', [tileOf(5, 0, 0, 0x3800), tileOf(1, 10, 0, 0x3400), tileOf(1, 2, 11, 0x3000), tileOf(1, 2, 0, 0x2c00)])).ok).toBe(true);
      expect((await parts.store.saveBrushTiles('set-b', [tileOf(0, 0, 0, 0x2c00)])).ok).toBe(true);
      const loaded = await parts.store.loadBrushTiles('set-a');
      expect(loaded.ok && loaded.value.map((tile) => [tile.layerIndex, tile.tx, tile.ty, tile.halfFloats[0]])).toEqual([[1, 2, 0, 0x2c00], [1, 2, 11, 0x3000], [1, 10, 0, 0x3400], [5, 0, 0, 0x3800]]);
      expect((await parts.store.saveBrushTiles('set-a', [tileOf(1, 10, 0, 0x3c00)])).ok).toBe(true); // 1.0 in every texel is neutral
      const after = await parts.store.loadBrushTiles('set-a');
      expect(after.ok && after.value.length).toBe(3);
      const untouched = await parts.store.loadBrushTiles('set-b');
      expect(untouched.ok && untouched.value.length).toBe(1);
    });

    it('R4 deleting a project removes its record, sets, tiles, thumbnail and every file, and leaves another project whole', async () => {
      const parts = await setup();
      const doomed = await created(parts, 'Doomed');
      const kept = await created(parts, 'Kept');
      for (const id of [doomed, kept]) {
        await parts.store.saveSet(id, sampleNewSet(`set-${id}`));
        await parts.store.saveBrushTiles(`set-${id}`, [tileOf(0, 0, 0, 0x3800)]);
        await parts.store.saveThumbnail(id, new Blob([Uint8Array.from([1])], { type: 'image/jpeg' }));
        await parts.store.writeBlob(id, 'pictures/p.png', bytes(5));
      }
      expect((await parts.store.deleteProjects([doomed, 'unknown'])).ok).toBe(true);
      expect(await parts.store.loadProject(doomed)).toMatchObject({ ok: false, error: { code: 'not-found' } });
      expect(await parts.store.loadSet(`set-${doomed}`)).toMatchObject({ ok: false });
      const tiles = await parts.backend.database.run(ALL, 'readonly', (tx) => tx.listTilesOfSet(`set-${doomed}`));
      expect(tiles).toEqual({ ok: true, value: [] });
      expect(await parts.store.loadThumbnail(doomed)).toBeNull();
      expect(await parts.backend.blobs.list(doomed)).toEqual([]);
      expect((await parts.store.loadProject(kept)).ok).toBe(true);
      expect((await parts.store.loadSet(`set-${kept}`)).ok).toBe(true);
      expect((await parts.store.loadBrushTiles(`set-${kept}`)).ok).toBe(true);
      expect(await parts.store.loadThumbnail(kept)).not.toBeNull();
      expect(await parts.backend.blobs.list(kept)).toContain('pictures/p.png');
    });

    it('R4 a whole project restored in one step lists, loads its sets and tiles, and refuses an id already in use', async () => {
      const parts = await setup();
      const source = await created(parts, 'Source');
      await parts.store.saveSet(source, sampleNewSet('set-a'));
      await parts.store.saveBrushTiles('set-a', [tileOf(1, 2, 3, 0x3800)]);
      const project = await parts.store.loadProject(source);
      const set = await parts.store.loadSet('set-a');
      const tiles = await parts.store.loadBrushTiles('set-a');
      if (!project.ok || !set.ok || !tiles.ok) throw new Error('setup failed');
      await parts.store.deleteProjects([source]);
      const restored = await parts.store.restoreProject({ project: project.value, sets: [set.value], tiles: tiles.value.map((tile) => ({ ...tile, setId: 'set-a' })) });
      expect(restored.ok).toBe(true);
      expect((await parts.store.loadSet('set-a')).ok).toBe(true);
      const back = await parts.store.loadBrushTiles('set-a');
      expect(back.ok && back.value.map((tile) => [tile.layerIndex, tile.tx, tile.ty, tile.halfFloats[7]])).toEqual([[1, 2, 3, 0x3800]]);
      expect(await parts.store.restoreProject({ project: project.value, sets: [], tiles: [] })).toMatchObject({ ok: false, error: { code: 'corrupt' } });
    });

    it('R7 a run that throws keeps none of its writes, and a run that stops itself returns that store error as is', async () => {
      const parts = await setup();
      const id = await created(parts, 'Stays');
      const thrown = await parts.backend.database.run(ALL, 'readwrite', async (tx) => {
        await tx.remove('projects', id);
        throw new Error('boom');
      });
      expect(thrown.ok).toBe(false);
      expect((await parts.store.loadProject(id)).ok).toBe(true);
      const stopped = await parts.backend.database.run(ALL, 'readwrite', async (tx) => {
        await tx.remove('projects', id);
        throw new StoreAbort(storeFailure('not-found', 'Gone.').error);
      });
      expect(stopped).toEqual(storeFailure('not-found', 'Gone.'));
      expect((await parts.store.loadProject(id)).ok).toBe(true);
    });

    it('R7 a writing run sees its own writes: get, the project list and the sets of a project', async () => {
      const parts = await setup();
      const result = await parts.backend.database.run(ALL, 'readwrite', async (tx) => {
        await tx.putAt('settings', 'app', { mark: 1 });
        await tx.put('sets', { id: 'own-set', projectId: 'own-project' });
        await tx.put('brushTiles', { setId: 'own-set', layerIndex: 0, tx: 0, ty: 0, size: 64, halfFloats: new Uint16Array(4096).fill(5) });
        return { settings: await tx.get('settings', 'app'), sets: (await tx.listSetsOfProject('own-project')).map((set) => set.id), tiles: (await tx.listTilesOfSet('own-set')).length };
      });
      expect(result).toEqual({ ok: true, value: { settings: { mark: 1 }, sets: ['own-set'], tiles: 1 } });
    });
  });
}

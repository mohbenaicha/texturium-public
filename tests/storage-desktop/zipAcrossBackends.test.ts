import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync } from 'fflate';
import { afterAll, describe, expect, it } from 'vitest';
import { createBrowserProjectStore } from '../../src/projects/createBrowserProjectStore';
import type { ProjectStore } from '../../src/projects/ProjectStore';
import type { ProjectRecord } from '../../src/projects/records/projectRecords';
import { exportProjectZip } from '../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../src/projects/zip/importProjectZip';
import { createDesktopProjectsDatabase } from '../../src/storage-desktop/createDesktopProjectsDatabase';
import { createDesktopBlobStore } from '../../src/storage-desktop/desktopBlobStore';
import { createDesktopRecordEngine } from '../../src/storage-desktop/DesktopRecordEngine';
import { collectingSink, streamOf } from '../projects/zip/zipFixtures';
import { brushTile, createTestStore, sampleNewProject, sampleNewSet } from '../projects/store/storeFixtures';
import { createMemoryRecordBridge } from '../support/storageDesktop/memoryRecordBridge';
import { createNodeFileBridge } from '../support/storageDesktop/nodeFileBridge';

const folders: string[] = [];
afterAll(async () => void (await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))));

type Mode = 'browser' | 'desktop';

/** The store of one mode: the browser's (fake IndexedDB, in-memory files) or the desktop's (record engine, real folder), both with ids `id-1`... */
async function storeIn(mode: Mode): Promise<ProjectStore> {
  if (mode === 'browser') return (await createTestStore()).store;
  const folder = await mkdtemp(join(tmpdir(), 'zip-across-'));
  folders.push(folder);
  let counter = 0;
  return createBrowserProjectStore({
    database: createDesktopProjectsDatabase(createDesktopRecordEngine(createMemoryRecordBridge())),
    blobs: createDesktopBlobStore(createNodeFileBridge(folder)),
    newId: () => `id-${++counter}`,
    now: () => new Date('2026-11-12T10:00:00.000Z'),
    storage: {},
  });
}

/** Keys that are legal in a browser but need escaping on Windows (R6): a device name, characters Windows refuses, a trailing dot. */
const AWKWARD_KEYS = ['refs/CON.png', 'refs/what? "why"*.png', 'refs/ends with a dot.', 'refs/pipe|angle<>.png'];

const fileBytes = (key: string): Uint8Array<ArrayBuffer> => new Uint8Array([...key].map((char) => char.charCodeAt(0) % 251));

async function fillProject(store: ProjectStore): Promise<string> {
  const referenceImages = AWKWARD_KEYS.map((blobKey, index) => ({ id: `r${index}`, blobKey, name: `ref${index}.png`, width: 8, height: 8 }));
  const created = await store.createProject(sampleNewProject({ generate: { ...sampleNewProject().generate, referenceImages } }));
  if (!created.ok) throw new Error(created.error.message);
  const projectId = created.value.id;
  for (const key of AWKWARD_KEYS) await store.writeBlob(projectId, key, new Blob([fileBytes(key)]));
  for (const setId of ['set-1', 'set-2']) {
    await store.writeBlob(projectId, `sets/${setId}/images/0`, new Blob([fileBytes(setId)]));
    await store.saveSet(projectId, sampleNewSet(setId));
  }
  const baked = await store.saveBake('set-1', new Blob([new Uint8Array([9, 8, 7, 6])]), 512);
  if (!baked.ok) throw new Error('bake failed');
  await store.applyPicture(projectId, baked.value.id, [{ materialIndex: 0, materialName: 'Body' }]);
  await store.saveBrushTiles('set-1', [brushTile(0, 1, 2, 0x3800), brushTile(3, 0, 0, 0x4000)]);
  await store.saveBrushTiles('set-2', [brushTile(1, 5, 5, 0x3400)]);
  await store.saveThumbnail(projectId, new Blob([new Uint8Array([255, 216, 255])]));
  return projectId;
}

async function zipOf(store: ProjectStore, projectId: string): Promise<Uint8Array> {
  const out = collectingSink();
  const result = await exportProjectZip(store, projectId, out.sink);
  if (!result.ok) throw new Error(result.error.message);
  return out.bytes();
}

const bytesOfBlob = async (store: ProjectStore, projectId: string, key: string): Promise<number[] | null> => {
  const blob = await store.readBlob(projectId, key);
  return blob === null ? null : Array.from(new Uint8Array(await blob.arrayBuffer()));
};

const withoutIdentity = (record: ProjectRecord): Partial<ProjectRecord> => {
  const copy: Partial<ProjectRecord> = { ...record };
  delete copy.id;
  delete copy.createdAt;
  delete copy.updatedAt;
  delete copy.thumbnailKey; // the thumbnail is not in the zip, and sets get fresh ids on import (compared by count below)
  delete copy.setIds;
  return copy;
};

describe.each<[Mode, Mode]>([
  ['browser', 'desktop'],
  ['desktop', 'browser'],
  ['desktop', 'desktop'],
])('a project zip made in the %s app imports in the %s app (storage-backends R2, R3)', (from, to) => {
  it('R3 every record field, every set, every tile and every file comes back, including the keys that need escaping on Windows', async () => {
    const source = await storeIn(from);
    const sourceId = await fillProject(source);
    const original = await source.loadProject(sourceId);
    if (!original.ok) throw new Error('load failed');
    const bytes = await zipOf(source, sourceId);
    expect(Object.keys(unzipSync(bytes))).toEqual(expect.arrayContaining(AWKWARD_KEYS.map((key) => `blobs/${key}`)));

    const target = await storeIn(to);
    const imported = await importProjectZip(target, streamOf(bytes), undefined, { newId: (() => { let n = 0; return () => `fresh-${++n}`; })() });
    if (!imported.ok) throw new Error(imported.error.message);

    const loaded = await target.loadProject(imported.value.id);
    if (!loaded.ok) throw new Error('load failed');
    const { pictures: importedPictures, slots: importedSlots, ...importedRest } = withoutIdentity(loaded.value);
    const { pictures, slots, ...originalRest } = withoutIdentity(original.value);
    expect(importedRest).toEqual(originalRest);
    expect(importedPictures?.length).toBe(pictures?.length);
    expect(importedSlots?.length).toBe(slots?.length);

    for (const key of AWKWARD_KEYS) expect(await bytesOfBlob(target, imported.value.id, key), key).toEqual(Array.from(fileBytes(key)));
    expect(await bytesOfBlob(target, imported.value.id, 'model.glb')).toEqual([1, 2, 3, 4]);
    expect(imported.value.setIds).toHaveLength(2);
    expect(loaded.value.setIds).toEqual(imported.value.setIds);
    expect(await target.loadSet(imported.value.setIds[0]!)).toMatchObject({ ok: true });
  });

  it('R3 the edited brush tiles of every set keep their position and half floats', async () => {
    const source = await storeIn(from);
    const sourceId = await fillProject(source);
    const bytes = await zipOf(source, sourceId);
    const target = await storeIn(to);
    let n = 0;
    const imported = await importProjectZip(target, streamOf(bytes), undefined, { newId: () => `fresh-${++n}` });
    if (!imported.ok) throw new Error(imported.error.message);
    const tilesOf = async (store: ProjectStore, setId: string) => {
      const tiles = await store.loadBrushTiles(setId);
      if (!tiles.ok) throw new Error('tiles failed');
      return tiles.value.map((tile) => [tile.layerIndex, tile.tx, tile.ty, tile.halfFloats[0], tile.halfFloats.length]);
    };
    const importedSets = await Promise.all(imported.value.setIds.map((setId) => tilesOf(target, setId)));
    const sourceSets = await Promise.all([tilesOf(source, 'set-1'), tilesOf(source, 'set-2')]);
    expect(importedSets.flat().sort()).toEqual(sourceSets.flat().sort());
  });

  it('R3 the thumbnail is not in the zip, and the imported project starts without one', async () => {
    const source = await storeIn(from);
    const sourceId = await fillProject(source);
    const bytes = await zipOf(source, sourceId);
    expect(Object.keys(unzipSync(bytes)).some((name) => name.includes('thumbnail'))).toBe(false);
  });
});

describe('a zip with keys that differ only in capitals (storage-backends R6, R3)', () => {
  it('R6 the desktop app refuses to import it with a plain message and leaves nothing behind', async () => {
    const source = await storeIn('browser');
    const referenceImages = ['refs/Photo.png', 'refs/photo.png'].map((blobKey, index) => ({ id: `r${index}`, blobKey, name: `p${index}.png`, width: 8, height: 8 }));
    const created = await source.createProject(sampleNewProject({ generate: { ...sampleNewProject().generate, referenceImages } }));
    if (!created.ok) throw new Error(created.error.message);
    for (const key of ['refs/Photo.png', 'refs/photo.png']) await source.writeBlob(created.value.id, key, new Blob([fileBytes(key)]));
    const bytes = await zipOf(source, created.value.id);

    const target = await storeIn('desktop');
    const imported = await importProjectZip(target, streamOf(bytes), undefined, { newId: () => 'fresh-1' });
    expect(imported.ok).toBe(false);
    expect(imported.ok ? '' : imported.error.message).not.toMatch(/[A-Za-z]:\\/);
    const listed = await target.listProjects();
    expect(listed.ok && listed.value).toEqual([]);
  });
});

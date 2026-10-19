import { unzipSync, zipSync, type Zippable } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { importProjectZip, type ImportTarget } from '../../../src/projects/zip/importProjectZip';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { blobBytes, createTestStore, type TestStore } from '../store/storeFixtures';
import { collectingSink, storeWithFullProject, streamOf } from './zipFixtures';

const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));
const decode = (bytes: Uint8Array): Record<string, unknown> => JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;

type Entries = Record<string, Uint8Array>;

async function exportedEntries(): Promise<{ entries: Entries; source: TestStore & { projectId: string } }> {
  const source = await storeWithFullProject();
  const out = collectingSink();
  await exportProjectZip(source.store, source.projectId, out.sink);
  return { entries: unzipSync(out.bytes()), source };
}

/** Zips the entries in the order given, writing a manifest first that lists all the others (unless `manifest` is given). */
function zipWithManifest(entries: Entries, manifest?: Record<string, unknown> | null): Uint8Array {
  const { 'manifest.json': original, ...rest } = entries;
  const base = decode(original ?? encode({}));
  const listed = { ...base, files: Object.entries(rest).map(([path, content]) => ({ path, bytes: content.byteLength })), ...manifest };
  const zippable: Zippable = manifest === null ? { ...rest } : { 'manifest.json': encode(listed), ...rest };
  return zipSync(zippable, { level: 0 });
}

const importing = (target: TestStore, zip: Uint8Array, pieceSize = 4096, onProgress?: (done: number, total: number) => void) => importProjectZip(target.store, streamOf(zip, pieceSize), onProgress);

async function expectNothingLeft(target: TestStore): Promise<void> {
  expect(await target.store.listProjects()).toEqual({ ok: true, value: [] });
  expect(await target.blobs.list('id-1')).toEqual([]);
}

describe('importProjectZip', () => {
  it('R2 export then import in a fresh store restores the records, tiles and files, leaving the thumbnail out', async () => {
    const { entries, source } = await exportedEntries();
    const target = await createTestStore();
    const result = await importing(target, zipWithManifest(entries));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const original = await source.store.loadProject(source.projectId);
    if (!original.ok) throw new Error('load failed');
    const expected: Record<string, unknown> = { ...original.value };
    for (const key of ['thumbnailKey', 'updatedAt']) delete expected[key];
    expect(result.value).toMatchObject(expected);
    expect(result.value.thumbnailKey).toBeUndefined();
    expect(result.value.id).toBe(source.projectId); // free in the fresh store, so it keeps it
    for (const setId of ['set-1', 'set-2']) {
      const [a, b] = await Promise.all([source.store.loadSet(setId), target.store.loadSet(setId)]);
      expect(b).toEqual(a);
      const [ta, tb] = await Promise.all([source.store.loadBrushTiles(setId), target.store.loadBrushTiles(setId)]);
      expect(tb).toEqual(ta);
    }
    for (const key of await source.blobs.list(source.projectId)) {
      if (key === 'thumbnail.jpg' || key.includes('thumbnail')) continue;
      expect(await blobBytes(await target.store.readBlob(result.value.id, key)), key).toEqual(await blobBytes(await source.store.readBlob(source.projectId, key)));
    }
    expect(await target.store.readBlob(result.value.id, 'thumbnail.jpg')).toBeNull();
  });

  it('R2 sets the update time to the import time and keeps the creation time', async () => {
    const { entries, source } = await exportedEntries();
    const target = await createTestStore();
    target.advance(5000);
    const result = await importing(target, zipWithManifest(entries));
    const original = await source.store.loadProject(source.projectId);
    if (!result.ok || !original.ok) throw new Error('failed');
    expect(result.value.createdAt).toBe(original.value.createdAt);
    expect(Date.parse(result.value.updatedAt)).toBeGreaterThan(Date.parse(original.value.updatedAt));
  });

  it('R2 reads a zip delivered one byte at a time', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    expect((await importing(target, zipWithManifest(entries), 1)).ok).toBe(true);
  });

  it('R2 reads a zip a real exporter compressed', async () => {
    const { source } = await exportedEntries();
    const out = collectingSink();
    await exportProjectZip(source.store, source.projectId, out.sink);
    const target = await createTestStore();
    expect((await importing(target, out.bytes(), 777)).ok).toBe(true);
  });

  it('R2 a project or set id already in the store gets a fresh id, and its paths and tiles follow', async () => {
    const { entries, source } = await exportedEntries();
    const result = await importProjectZip(source.store, streamOf(zipWithManifest(entries)), undefined, { newId: (() => { let n = 0; return () => `fresh-${++n}`; })() });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.id).not.toBe(source.projectId);
    expect(result.value.setIds).toHaveLength(2);
    expect(result.value.setIds.every((id) => id.startsWith('fresh-'))).toBe(true);
    for (const setId of result.value.setIds) {
      const set = await source.store.loadSet(setId);
      if (!set.ok) throw new Error('set missing');
      expect(set.value.projectId).toBe(result.value.id);
      expect(set.value.returnedImage.blobKey).toBe(`sets/${setId}/returned.png`);
      expect(await source.store.readBlob(result.value.id, set.value.returnedImage.blobKey)).not.toBeNull();
    }
    const tileCounts = await Promise.all(result.value.setIds.map(async (setId) => { const tiles = await source.store.loadBrushTiles(setId); return tiles.ok ? tiles.value.length : -1; }));
    expect(tileCounts.sort()).toEqual([1, 2]);
    expect(result.value.setIds).toContain(result.value.textures.find((texture) => texture.source === 'baked')?.setId);
    const original = await source.store.loadProject(source.projectId);
    expect(original.ok && original.value.setIds).toEqual(['set-1', 'set-2']); // the project already there is untouched
  });

  it('R2 progress counts the manifest and every entry, ending at the total', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    const onProgress = vi.fn();
    await importing(target, zipWithManifest(entries), 4096, onProgress);
    const calls = onProgress.mock.calls as [number, number][];
    const total = Object.keys(entries).length;
    expect(calls.map(([done]) => done)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
    expect(calls.every(([, of]) => of === total)).toBe(true);
  });

  describe('rejects a zip that is not what we exported, with a reason and nothing left behind', () => {
    const without = (entries: Entries, path: string): Entries => Object.fromEntries(Object.entries(entries).filter(([name]) => name !== path));
    const cases: [string, (entries: Entries) => Uint8Array][] = [
      ['has no manifest', (e) => zipWithManifest(without(e, 'manifest.json'), null)],
      ['starts with something other than the manifest', (e) => { const { 'manifest.json': m, 'project.json': p, ...rest } = e; return zipSync({ 'project.json': p!, 'manifest.json': m!, ...rest }, { level: 0 }); }],
      ['was made by another app', (e) => zipWithManifest(e, { app: 'other' })],
      ['has a manifest that is not JSON', (e) => zipSync({ ...e, 'manifest.json': new Uint8Array([1, 2, 3]) }, { level: 0 })],
      ['has a path with ..', (e) => zipWithManifest({ ...e, 'blobs/../evil.bin': new Uint8Array([1]) })],
      ['has a path with a backslash', (e) => zipWithManifest({ ...e, 'blobs/a\\b.bin': new Uint8Array([1]) })],
      ['has a path with a leading slash', (e) => zipWithManifest({ ...e, '/blobs/a.bin': new Uint8Array([1]) })],
      ['has an entry of an unknown kind', (e) => zipWithManifest({ ...e, 'notes.txt': new Uint8Array([1]) })],
      ['has the entries out of order', (e) => { const { 'manifest.json': m, 'project.json': p, 'brushTiles.bin': t, ...rest } = e; return zipSync({ 'manifest.json': m!, 'brushTiles.bin': t!, 'project.json': p!, ...rest }, { level: 0 }); }],
      ['has a file the project does not use', (e) => zipWithManifest({ ...e, 'blobs/extra.bin': new Uint8Array([1]) })],
      ['lacks a file the project uses', (e) => zipWithManifest(without(e, 'blobs/refs/r1.png'))],
      ['has a file whose size differs from the manifest', (e) => { const sized = zipWithManifest(e); const files = unzipSync(sized); const manifest = decode(files['manifest.json']!) as { files: { path: string; bytes: number }[] }; manifest.files[manifest.files.length - 1]!.bytes += 1; return zipSync({ ...files, 'manifest.json': encode(manifest) }, { level: 0 }); }],
      ['lists files the manifest does not match', (e) => zipWithManifest(e, { files: [] })],
      ['has a project record that is not JSON', (e) => zipWithManifest({ ...e, 'project.json': new Uint8Array([123, 1]) })],
      ['has a project record that is not a project', (e) => zipWithManifest({ ...e, 'project.json': encode({ id: 'x' }) })],
      ['has a set record that is not a set', (e) => zipWithManifest({ ...e, 'sets/set-1.json': encode({ id: 'set-1' }) })],
      ['has a set record for another project', (e) => zipWithManifest({ ...e, 'sets/set-1.json': encode({ ...decode(e['sets/set-1.json']!), projectId: 'someone-else' }) })],
      ['has a brush tile file that is cut off', (e) => zipWithManifest({ ...e, 'brushTiles.bin': e['brushTiles.bin']!.slice(0, 100) })],
      ['has more than 5000 entries', (e) => zipWithManifest({ ...e, ...Object.fromEntries(Array.from({ length: 5001 }, (_, i) => [`blobs/n${i}.bin`, new Uint8Array(0)])) })],
      ['is cut off', (e) => { const zip = zipWithManifest(e); return zip.slice(0, Math.floor(zip.length * 0.7)); }],
    ];
    it.each(cases)('R2 a zip that %s', async (_name, build) => {
      const { entries } = await exportedEntries();
      const target = await createTestStore();
      const result = await importing(target, build(entries));
      expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
      expect(!result.ok && result.error.message.length).toBeGreaterThan(5);
      await expectNothingLeft(target);
    });

    it('R2 text that is not a zip, and an empty input', async () => {
      const target = await createTestStore();
      expect(await importing(target, new TextEncoder().encode('this is not a zip file at all, only text'.repeat(10)))).toMatchObject({ ok: false, error: { code: 'corrupt' } });
      expect(await importing(target, new Uint8Array(0))).toMatchObject({ ok: false, error: { code: 'corrupt' } });
      await expectNothingLeft(target);
    });

    it('R2 an entry larger than the cap is refused while it is unpacked', async () => {
      const { entries } = await exportedEntries();
      const target = await createTestStore();
      const huge = new Uint8Array(65 * 1024 * 1024);
      const result = await importing(target, zipSync({ ...zipWithManifestEntries(entries), 'project.json': huge }, { level: 1 }));
      expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
      expect(!result.ok && result.error.message).toContain('too large');
      await expectNothingLeft(target);
    });
  });

  it('R2 a zip from a newer version is refused as schema-too-new', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    const result = await importing(target, zipWithManifest(entries, { schemaVersion: 99 }));
    expect(result).toMatchObject({ ok: false, error: { code: 'schema-too-new' } });
    await expectNothingLeft(target);
  });

  it('R2 when the records cannot be stored the files already written are removed', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    const failing: ImportTarget = { ...target.store, restoreProject: async () => ({ ok: false, error: { code: 'quota-exceeded', message: 'full' } }) };
    const result = await importProjectZip(failing, streamOf(zipWithManifest(entries)));
    expect(result).toMatchObject({ ok: false, error: { code: 'quota-exceeded' } });
    expect(await target.blobs.list('id-1')).toEqual([]);
    expect(await target.blobs.list('id-2')).toEqual([]);
    expect(Object.keys(entries).length).toBeGreaterThan(5);
  });

  it('R2 a failed import does not remove a project that now exists under the same id', async () => {
    const { entries, source } = await exportedEntries();
    const target = await createTestStore();
    const racing: ImportTarget = {
      ...target.store,
      restoreProject: async (parts) => {
        await target.store.restoreProject(parts); // a rival import lands under the same id first
        return { ok: false, error: { code: 'aborted', message: 'raced' } };
      },
    };
    await importProjectZip(racing, streamOf(zipWithManifest(entries)));
    expect((await target.store.loadProject(source.projectId)).ok).toBe(true);
    expect((await target.store.readBlob(source.projectId, 'model.glb')) !== null).toBe(true);
  });

  it('R2 a store that refuses a file ends the import with that failure and removes what was written', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    let writes = 0;
    const flaky: ImportTarget = { ...target.store, writeBlob: async (projectId, key, blob) => (++writes === 3 ? { ok: false, error: { code: 'quota-exceeded', message: 'full' } } : target.store.writeBlob(projectId, key, blob)) };
    const result = await importProjectZip(flaky, streamOf(zipWithManifest(entries)));
    expect(result).toMatchObject({ ok: false, error: { code: 'quota-exceeded' } });
    await expectNothingLeft(target);
  });
});

function zipWithManifestEntries(entries: Entries): Entries {
  const { 'manifest.json': manifest, ...rest } = entries;
  const listed = { ...decode(manifest!), files: Object.entries(rest).map(([path, content]) => ({ path, bytes: content.byteLength })) };
  return { 'manifest.json': encode(listed), ...rest };
}

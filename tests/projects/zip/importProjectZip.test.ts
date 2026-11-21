import { bakeSetId } from '../projectFixtures';
import { Unzip, unzipSync, Zip, ZipDeflate, zipSync, type Zippable } from 'fflate';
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

/** Changes the last byte of `content` where it sits in `zip` (the zip's own checksum for it is left as it was). */
function flipLastByteOf(zip: Uint8Array, content: Uint8Array): Uint8Array {
  const flipped = zip.slice();
  const at = indexOfBytes(flipped, content);
  if (at < 0) throw new Error('the test file is not in the zip as plain bytes');
  flipped[at + content.length - 1] = flipped[at + content.length - 1]! ^ 0xff;
  return flipped;
}

function indexOfBytes(haystack: Uint8Array, needle: Uint8Array): number {
  for (let at = 0; at + needle.length <= haystack.length; at += 1) {
    let same = true;
    for (let i = 0; i < needle.length && same; i += 1) same = haystack[at + i] === needle[i];
    if (same) return at;
  }
  return -1;
}

const deflatedZip = (entries: Entries): Uint8Array => {
  const { 'manifest.json': original, ...rest } = entries;
  const listed = { ...decode(original!), files: Object.entries(rest).map(([path, content]) => ({ path, bytes: content.byteLength })) };
  return zipSync({ 'manifest.json': [encode(listed), { level: 0 }], ...Object.fromEntries(Object.entries(rest).map(([path, content]) => [path, [content, { level: path === 'project.json' ? 6 : 0 }]])) } as Zippable);
};

/** What `project.json` looks like inside `deflatedZip`: its last compressed byte is the one a test changes. */
function deflatedBytesOf(entries: Entries, path: string): Uint8Array {
  const compressed = zipSync({ [path]: [entries[path]!, { level: 6 }] });
  const nameLength = new DataView(compressed.buffer).getUint16(26, true);
  const extraLength = new DataView(compressed.buffer).getUint16(28, true);
  const size = new DataView(compressed.buffer).getUint32(18, true);
  return compressed.slice(30 + nameLength + extraLength, 30 + nameLength + extraLength + size);
}

/** Fresh ids `imported-1`, `imported-2`, ... so a test knows which project id an import used. */
const countingIds = (): (() => string) => {
  let n = 0;
  return () => `imported-${++n}`;
};

const importing = (target: TestStore, zip: Uint8Array, pieceSize = 4096, onProgress?: (done: number, total: number) => void) => importProjectZip(target.store, streamOf(zip, pieceSize), onProgress, { newId: countingIds() });

async function expectNothingLeft(target: TestStore): Promise<void> {
  expect(await target.store.listProjects()).toEqual({ ok: true, value: [] });
  expect(await target.blobs.list('imported-1')).toEqual([]);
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
    for (const key of ['id', 'thumbnailKey', 'updatedAt', 'setIds', 'pictures']) delete expected[key]; // the ids are fresh, so what names them differs
    expect(result.value).toMatchObject(expected);
    expect(result.value.thumbnailKey).toBeUndefined();
    expect(result.value.id).toBe('imported-1'); // always a fresh project id, even though the old one is free here
    expect(result.value.setIds).toEqual(['imported-2', 'imported-3']);
    const newSetId = (setId: string): string => result.value.setIds[['set-1', 'set-2'].indexOf(setId)]!;
    const forTarget = (key: string): string => key.replace(/^sets\/(set-\d)\//, (_, id: string) => `sets/${newSetId(id)}/`);
    expect(result.value.pictures).toEqual(original.value.pictures.map((picture) => ({ ...picture, origin: { ...picture.origin, setId: newSetId(bakeSetId(picture)!) } })));
    expect(result.value.slots).toEqual(original.value.slots);
    for (const setId of ['set-1', 'set-2']) {
      const [a, b] = await Promise.all([source.store.loadSet(setId), target.store.loadSet(newSetId(setId))]);
      if (!a.ok || !b.ok) throw new Error('set missing');
      expect(b.value).toEqual({ ...a.value, id: newSetId(setId), projectId: result.value.id, images: a.value.images.map((image) => ({ ...image, blobKey: forTarget(image.blobKey) })) });
      const [ta, tb] = await Promise.all([source.store.loadBrushTiles(setId), target.store.loadBrushTiles(newSetId(setId))]);
      expect(tb).toEqual(ta);
    }
    for (const key of await source.blobs.list(source.projectId)) {
      if (key === 'thumbnail.jpg' || key.includes('thumbnail')) continue;
      expect(await blobBytes(await target.store.readBlob(result.value.id, forTarget(key))), key).toEqual(await blobBytes(await source.store.readBlob(source.projectId, key)));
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

  it('R17 export then import of a project whose model was replaced restores the new model file under its key', async () => {
    const source = await storeWithFullProject();
    const stored = await source.store.loadProject(source.projectId);
    if (!stored.ok) throw new Error('load failed');
    await source.store.writeBlob(source.projectId, 'model-new.glb', new Blob([new Uint8Array([9, 9])]));
    const replaced = await source.store.replaceProjectModel(source.projectId, { modelBlobKey: 'model-new.glb', mesh: { ...stored.value.mesh, uvSource: 'generated' } });
    expect(replaced.ok).toBe(true);
    const out = collectingSink();
    await exportProjectZip(source.store, source.projectId, out.sink);
    const target = await createTestStore();
    const result = await importing(target, out.bytes());
    if (!result.ok) throw new Error('import failed');
    expect(result.value).toMatchObject({ modelBlobKey: 'model-new.glb', mesh: { uvSource: 'generated' } });
    expect(await blobBytes(await target.store.readBlob(result.value.id, 'model-new.glb'))).toEqual([9, 9]);
  });

  it('R2 importing into the store the project came from gives fresh ids, and the set paths and tiles follow', async () => {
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
      expect(set.value.images[0]!.blobKey).toBe(`sets/${setId}/images/0`);
      expect(await source.store.readBlob(result.value.id, set.value.images[0]!.blobKey)).not.toBeNull();
    }
    const tileCounts = await Promise.all(result.value.setIds.map(async (setId) => { const tiles = await source.store.loadBrushTiles(setId); return tiles.ok ? tiles.value.length : -1; }));
    expect(tileCounts.sort()).toEqual([1, 2]);
    expect(result.value.setIds).toContain(bakeSetId(result.value.pictures[0]!));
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
      ['has no brush tile file', (e) => zipWithManifest(without(e, 'brushTiles.bin'))],
      ['has its central directory cut off', (e) => { const zip = zipWithManifest(e); return zip.slice(0, new DataView(zip.buffer, zip.byteOffset, zip.byteLength).getUint32(zip.length - 22 + 16, true)); }],
      ['has no end record', (e) => { const zip = zipWithManifest(e); return zip.slice(0, zip.length - 22); }],
      ['has a stored file with one byte changed while the recorded checksum stayed (projects R12)', (e) => flipLastByteOf(zipWithManifest(e), e['blobs/refs/r1.png']!)],
      ['has a record with one byte changed inside the deflated data (projects R12)', (e) => flipLastByteOf(deflatedZip(e), deflatedBytesOf(e, 'project.json'))],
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

    it('R2 an entry whose header does not say its size is refused as it unpacks, when the zip is a few kilobytes', async () => {
      const { entries } = await exportedEntries();
      const target = await createTestStore();
      const chunks: Uint8Array[] = [];
      const zip = new Zip((error, chunk) => { if (error) throw error; chunks.push(chunk); });
      const manifest = { ...decode(entries['manifest.json']!), files: [{ path: 'project.json', bytes: 5 }] };
      for (const [name, bytes] of [['manifest.json', encode(manifest)], ['project.json', new Uint8Array(70 * 1024 * 1024)]] as const) {
        const file = new ZipDeflate(name, { level: 1 }); // streamed entries carry their size after the data, not in the header
        zip.add(file);
        file.push(bytes, true);
      }
      zip.end();
      const bytes = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
      chunks.reduce((at, chunk) => (bytes.set(chunk, at), at + chunk.length), 0);
      expect(bytes.length).toBeLessThan(200_000);
      const result = await importing(target, bytes);
      expect(result).toMatchObject({ ok: false, error: { code: 'corrupt' } });
      expect(!result.ok && result.error.message).toContain('too large');
      await expectNothingLeft(target);
    });

    it('R2 the unzipper is fed in slices of at most 16 KiB however large the pieces that arrive', async () => {
      const { entries } = await exportedEntries();
      const target = await createTestStore();
      const big: Entries = { ...entries, 'blobs/model.glb': new Uint8Array(100_000).map((_, i) => (i * 31) % 251) };
      const zip = zipWithManifest(big);
      const push = vi.spyOn(Unzip.prototype, 'push');
      try {
        const result = await importProjectZip(target.store, streamOf(zip, zip.length), undefined, { newId: countingIds() }); // the whole zip in one piece
        expect(result.ok).toBe(true);
        const sizes = push.mock.calls.map(([chunk]) => chunk.length);
        expect(sizes.length).toBeGreaterThan(5);
        expect(Math.max(...sizes)).toBeLessThanOrEqual(16 * 1024);
      } finally {
        push.mockRestore();
      }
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
    const writeBlob = vi.fn(target.store.writeBlob);
    const failing: ImportTarget = { ...target.store, writeBlob, restoreProject: async () => ({ ok: false, error: { code: 'quota-exceeded', message: 'full' } }) };
    const result = await importProjectZip(failing, streamOf(zipWithManifest(entries)), undefined, { newId: countingIds() });
    expect(result).toMatchObject({ ok: false, error: { code: 'quota-exceeded' } });
    expect(writeBlob.mock.calls.length).toBeGreaterThan(4); // there was something to remove
    expect(await target.blobs.list('imported-1')).toEqual([]);
  });

  it('R2 the files of a failed import are removed whatever the failure was, without asking the store about projects', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    const failing: ImportTarget = { ...target.store, restoreProject: async () => ({ ok: false, error: { code: 'aborted', message: 'raced' } }) };
    await importProjectZip(failing, streamOf(zipWithManifest(entries)), undefined, { newId: countingIds() });
    expect(await target.blobs.list('imported-1')).toEqual([]);
  });

  it('R2 two imports at once, even of zips for the same project id, each keep their own files', async () => {
    const { entries } = await exportedEntries();
    const target = await createTestStore();
    const other = { ...entries, 'blobs/model.glb': new Uint8Array([9, 9, 9, 9]) };
    const [first, second] = await Promise.all([
      importProjectZip(target.store, streamOf(zipWithManifest(entries), 512)),
      importProjectZip(target.store, streamOf(zipWithManifest(other), 512)),
    ]);
    if (!first.ok || !second.ok) throw new Error(`an import failed: ${JSON.stringify(first.ok ? second : first)}`);
    expect(first.value.id).not.toBe(second.value.id);
    expect(await blobBytes(await target.store.readBlob(first.value.id, 'model.glb'))).toEqual(Array.from(entries['blobs/model.glb']!));
    expect(await blobBytes(await target.store.readBlob(second.value.id, 'model.glb'))).toEqual([9, 9, 9, 9]);
  });

  it('R2 a model, texture or reference file under a set that gets a fresh id is found under its new path', async () => {
    const { entries, source } = await exportedEntries();
    const project = decode(entries['project.json']!) as { modelBlobKey: string; generate: { referenceImages: { blobKey: string }[] } };
    const moved: Entries = { ...entries };
    const move = (from: string, to: string): void => {
      moved[`blobs/${to}`] = moved[`blobs/${from}`]!;
      delete moved[`blobs/${from}`];
    };
    move(project.modelBlobKey, 'sets/set-2/model.glb');
    move(project.generate.referenceImages[0]!.blobKey, 'sets/set-1/ref.png');
    moved['project.json'] = encode({ ...project, modelBlobKey: 'sets/set-2/model.glb', generate: { ...project.generate, referenceImages: [{ ...project.generate.referenceImages[0], blobKey: 'sets/set-1/ref.png' }] } });
    const result = await importProjectZip(source.store, streamOf(zipWithManifest(moved)), undefined, { newId: countingIds() }); // set-1 and set-2 are taken there
    if (!result.ok) throw new Error(result.error.message);
    const [model, reference] = [result.value.modelBlobKey, result.value.generate.referenceImages[0]!.blobKey];
    expect(model).not.toBe('sets/set-2/model.glb');
    expect(reference).not.toBe('sets/set-1/ref.png');
    expect(await source.store.readBlob(result.value.id, model)).not.toBeNull();
    expect(await source.store.readBlob(result.value.id, reference)).not.toBeNull();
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

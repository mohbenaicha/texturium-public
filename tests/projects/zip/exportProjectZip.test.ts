import { unzipSync } from 'fflate';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { createTestStore, sampleNewProject } from '../store/storeFixtures';
import { dumpFiles, readGolden, runStoredFormatScript, toPlain } from '../store/storedFormatScript';
import { collectingSink, storeWithFullProject, streamOf } from './zipFixtures';

const text = (bytes: Uint8Array): unknown => JSON.parse(new TextDecoder().decode(bytes));

describe('exportProjectZip', () => {
  it('R2 the entries come in the contract order, and the manifest lists them with their sizes', async () => {
    const { store, projectId } = await storeWithFullProject();
    const out = collectingSink();
    expect(await exportProjectZip(store, projectId, out.sink)).toEqual({ ok: true, value: { omittedPictures: 0 } });
    const files = unzipSync(out.bytes());
    const names = Object.keys(files);
    expect(names.slice(0, 5)).toEqual(['manifest.json', 'project.json', 'sets/set-1.json', 'sets/set-2.json', 'brushTiles.bin']);
    expect(names.slice(5).every((name) => name.startsWith('blobs/'))).toBe(true);
    expect(names.slice(5)).toEqual(expect.arrayContaining(['blobs/model.glb', 'blobs/pictures/id-2.png', 'blobs/refs/r1.png', 'blobs/sets/set-1/images/0', 'blobs/sets/set-2/images/0']));
    const manifest = text(files['manifest.json']!) as { app: string; schemaVersion: number; projectId: string; files: { path: string; bytes: number }[] };
    expect(manifest).toMatchObject({ app: 'texture-lab', schemaVersion: 7, projectId });
    expect(manifest.files.map((file) => file.path)).toEqual(names.slice(1));
    for (const file of manifest.files) expect(files[file.path]!.byteLength, file.path).toBe(file.bytes);
  });

  it('R2 the project record leaves out the thumbnail marker, files come out byte for byte, and the picture and its slot are included', async () => {
    const { store, projectId } = await storeWithFullProject();
    const out = collectingSink();
    await exportProjectZip(store, projectId, out.sink);
    const files = unzipSync(out.bytes());
    const project = text(files['project.json']!) as { thumbnailKey?: string; pictures: { id: string; blobKey: string }[]; slots: { pictureId: string }[] };
    expect('thumbnailKey' in project).toBe(false);
    expect(project.slots.map((slot) => slot.pictureId)).toEqual([project.pictures[0]!.id]);
    expect(Array.from(files[`blobs/${project.pictures[0]!.blobKey}`]!)).toEqual([9, 8, 7, 6]);
    expect(Array.from(files['blobs/model.glb']!)).toEqual([1, 2, 3, 4]);
    expect(Array.from(files['blobs/refs/r1.png']!)).toEqual([7, 7, 7]);
    expect(files['blobs/sets/set-1/images/0']!.byteLength).toBe(300);
    expect(Object.keys(files).some((name) => name.includes('thumbnail'))).toBe(false);
  });

  it('R2 the brush tile file holds the edited tiles of every set', async () => {
    const { store, projectId } = await storeWithFullProject();
    const out = collectingSink();
    await exportProjectZip(store, projectId, out.sink);
    const tiles = unzipSync(out.bytes())['brushTiles.bin']!;
    const tileBytes = 2 + 'set-1'.length + 9 + 8192;
    expect(tiles.byteLength).toBe(tileBytes * 3);
  });

  it('R2 a project with no sets exports a record, an empty tile file and its files', async () => {
    const { store } = await createTestStore();
    const created = await store.createProject(sampleNewProject());
    if (!created.ok) throw new Error('create failed');
    const out = collectingSink();
    expect((await exportProjectZip(store, created.value.id, out.sink)).ok).toBe(true);
    const files = unzipSync(out.bytes());
    expect(files['brushTiles.bin']!.byteLength).toBe(0);
    expect(Object.keys(files).filter((name) => name.startsWith('sets/'))).toEqual([]);
  });

  it('R2 a file a record points to that is missing fails the export naming it, and writes nothing', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    await blobs.delete(projectId, 'refs/r1.png');
    const out = collectingSink();
    const result = await exportProjectZip(store, projectId, out.sink);
    expect(result).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(!result.ok && result.error.message).toContain('refs/r1.png');
    expect(out.writes()).toBe(0);
  });

  it('R2 an export that cannot start (a missing file or project) aborts the sink so a picked file is not left open', async () => {
    const aborted = vi.fn();
    const sink = new WritableStream<Uint8Array>({ abort: aborted });
    const { store, blobs, projectId } = await storeWithFullProject();
    await blobs.delete(projectId, 'refs/r1.png');
    expect(await exportProjectZip(store, projectId, sink)).toMatchObject({ ok: false, error: { code: 'not-found' } });
    expect(aborted).toHaveBeenCalledTimes(1);
    const unknown = vi.fn();
    await exportProjectZip(store, 'nope', new WritableStream<Uint8Array>({ abort: unknown }));
    expect(unknown).toHaveBeenCalledTimes(1);
  });

  it('textures R17 a storage error while the picture files are read gives aborted and aborts the sink instead of throwing', async () => {
    const { store, projectId } = await storeWithFullProject();
    const aborted = vi.fn();
    const failing = { loadProject: store.loadProject, loadSet: store.loadSet, loadBrushTiles: store.loadBrushTiles, readBlob: async () => Promise.reject(new Error('disk')) };
    expect(await exportProjectZip(failing, projectId, new WritableStream<Uint8Array>({ abort: aborted }))).toMatchObject({ ok: false, error: { code: 'aborted' } });
    expect(aborted).toHaveBeenCalledTimes(1);
  });

  it('R2 an unknown project fails with not-found', async () => {
    const { store } = await createTestStore();
    expect(await exportProjectZip(store, 'nope', collectingSink().sink)).toMatchObject({ ok: false, error: { code: 'not-found' } });
  });

  it('R2 a sink that fails gives aborted', async () => {
    const { store, projectId } = await storeWithFullProject();
    const out = collectingSink({ failOnWrite: 3 });
    expect(await exportProjectZip(store, projectId, out.sink)).toMatchObject({ ok: false, error: { code: 'aborted' } });
  });

  it('R2 progress counts the manifest and every entry, ending at the total', async () => {
    const { store, projectId } = await storeWithFullProject();
    const onProgress = vi.fn();
    await exportProjectZip(store, projectId, collectingSink().sink, onProgress);
    const calls = onProgress.mock.calls as [number, number][];
    const total = calls[0]![1];
    expect(calls.map(([done]) => done)).toEqual(Array.from({ length: total }, (_, i) => i + 1));
    expect(total).toBe(1 + 1 + 2 + 1 + 5); // manifest, project, two sets, tiles, model + picture + reference + two returned images
  });

  it('textures R17 a picture whose file is missing is left out with its slots and counted, and the export still succeeds', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    await blobs.delete(projectId, 'pictures/id-2.png');
    const out = collectingSink();
    expect(await exportProjectZip(store, projectId, out.sink)).toEqual({ ok: true, value: { omittedPictures: 1 } });
    const files = unzipSync(out.bytes());
    const project = text(files['project.json']!) as { pictures: unknown[]; slots: unknown[] };
    expect(project.pictures).toEqual([]);
    expect(project.slots).toEqual([]);
    expect(Object.keys(files).some((name) => name.startsWith('blobs/pictures/'))).toBe(false);
    const stored = await store.loadProject(projectId);
    expect(stored.ok && stored.value.pictures).toHaveLength(1); // the stored project is not changed
  });

  it('R2 it writes a large file to the sink in pieces', async () => {
    const { store, projectId } = await storeWithFullProject();
    await store.writeBlob(projectId, 'refs/r1.png', new Blob([new Uint8Array(300_000).map((_, i) => (i * 7) % 251)]));
    const out = collectingSink();
    await exportProjectZip(store, projectId, out.sink);
    expect(out.writes()).toBeGreaterThan(5);
    expect(unzipSync(out.bytes())['blobs/refs/r1.png']!.byteLength).toBe(300_000);
  });
});

// P4-S0: the project of the stored-format script has one of every file a project can own (model, original, pictures, masks, normal bases, references, set images).
describe('the zip of a project with every kind of file', () => {
  afterEach(() => void vi.useRealTimers());

  async function exportedFullProject() {
    const test = await createTestStore();
    const { fullProjectId } = await runStoredFormatScript(test);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T12:00:00.000Z'));
    const out = collectingSink();
    const result = await exportProjectZip(test.store, fullProjectId, out.sink);
    vi.useRealTimers();
    return { ...test, projectId: fullProjectId, result, bytes: out.bytes() };
  }

  it('R13 the entries have the recorded names, order, compression and contents', async () => {
    const { result, bytes: zip } = await exportedFullProject();
    expect(result).toEqual({ ok: true, value: { omittedPictures: 0 } });
    const compression: Record<string, number> = {};
    const files = unzipSync(zip, { filter: (file) => ((compression[file.name] = file.compression), true) });
    const layout = await Promise.all(
      Object.entries(files).map(async ([name, content]) => ({
        name,
        compression: compression[name],
        content: name.endsWith('.json') ? text(content) : name === 'brushTiles.bin' ? await toPlain(content) : Array.from(content).join(','),
      })),
    );
    expect(layout).toEqual(readGolden('zipEntries.json'));
  });

  it('R12 importing that zip stores every file of the project again, byte for byte', async () => {
    const source = await exportedFullProject();
    const target = await createTestStore();
    let counter = 0;
    const imported = await importProjectZip(target.store, streamOf(source.bytes, 4096), undefined, { newId: () => `imp-${++counter}` });
    if (!imported.ok) throw new Error(imported.error.message);
    const original = await source.store.loadProject(source.projectId);
    if (!original.ok) throw new Error('load failed');
    const newSetIds = new Map(original.value.setIds.map((setId, index) => [setId, imported.value.setIds[index]!]));
    const expected = Object.entries((await dumpFiles(source.blobs, [source.projectId]))[source.projectId]!).map(([key, content]) => [key.replace(/^sets\/([^/]+)\//, (_, setId: string) => `sets/${newSetIds.get(setId)}/`), content]);
    expect((await dumpFiles(target.blobs, [imported.value.id]))[imported.value.id]).toEqual(Object.fromEntries(expected));
  });
});

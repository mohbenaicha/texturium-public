import { unzipSync, zipSync, type Zippable } from 'fflate';
import { describe, expect, it } from 'vitest';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { reidentifyImport } from '../../../src/projects/zip/reidentifyImport';
import { referencedBlobKeys } from '../../../src/projects/zip/referencedBlobKeys';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleProjectRecord } from '../projectFixtures';
import { blobBytes, bytes, createTestStore, sampleNewProject, sampleStoredV1Set, sampleTwoImageSet, type TestStore } from '../store/storeFixtures';
import { collectingSink, streamOf } from './zipFixtures';

// Custom R26, C4: project export and import carry every image file of a set; import gives each its new key; a version 1 set travels as a one-image set.

const IMAGE_0 = [1, 1, 1];
const IMAGE_1 = [2, 2, 2, 2];
const encode = (value: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(value));

async function storeWithProject(): Promise<TestStore & { projectId: string }> {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return { ...test, projectId: created.value.id };
}

async function storeWithTwoImageSet(): Promise<TestStore & { projectId: string }> {
  const test = await storeWithProject();
  await test.store.writeBlob(test.projectId, 'sets/set-1/images/0', bytes(...IMAGE_0));
  await test.store.writeBlob(test.projectId, 'sets/set-1/images/1', bytes(...IMAGE_1));
  await test.store.saveSet(test.projectId, sampleTwoImageSet('set-1'));
  return test;
}

async function storeWithVersion1Set(): Promise<TestStore & { projectId: string }> {
  const test = await storeWithProject();
  await test.store.writeBlob(test.projectId, 'sets/set-1/returned.png', bytes(...IMAGE_0));
  await test.database.run(['projects', 'sets'], 'readwrite', async (tx) => {
    await tx.put('sets', sampleStoredV1Set('set-1', test.projectId) as never);
    const project = await tx.get('projects', test.projectId);
    await tx.put('projects', { ...project!, setIds: ['set-1'] });
  });
  return test;
}

async function exportedZip(source: TestStore & { projectId: string }): Promise<Uint8Array> {
  const out = collectingSink();
  const result = await exportProjectZip(source.store, source.projectId, out.sink);
  expect(result.ok).toBe(true);
  return out.bytes();
}

const importFresh = async (zip: Uint8Array) => {
  const target = await createTestStore();
  let n = 0;
  const result = await importProjectZip(target.store, streamOf(zip), undefined, { newId: () => `imported-${++n}` });
  if (!result.ok) throw new Error(`import failed: ${result.error.message}`);
  return { target, project: result.value };
};

const entriesOf = (zip: Uint8Array): Record<string, Uint8Array> => unzipSync(zip);

describe('files a project with several images points to', () => {
  it('custom R26 every image file of every set is listed, once each', () => {
    const project = sampleProjectRecord();
    const two = { ...sampleTwoImageSet('set-1'), schemaVersion: 4, projectId: 'p' };
    const other = { ...sampleTwoImageSet('set-2'), schemaVersion: 4, projectId: 'p' };
    const keys = referencedBlobKeys(project, [two, other]).filter((key) => key.startsWith('sets/'));
    expect(keys.sort()).toEqual(['sets/set-1/images/0', 'sets/set-1/images/1', 'sets/set-2/images/0', 'sets/set-2/images/1']);
  });
});

describe('exporting sets with several images', () => {
  it('custom R26 the zip holds each image file of a two-image set byte for byte', async () => {
    const entries = entriesOf(await exportedZip(await storeWithTwoImageSet()));
    expect(Array.from(entries['blobs/sets/set-1/images/0']!)).toEqual(IMAGE_0);
    expect(Array.from(entries['blobs/sets/set-1/images/1']!)).toEqual(IMAGE_1);
    const record = JSON.parse(new TextDecoder().decode(entries['sets/set-1.json']!)) as SavedSetRecord;
    expect(record.schemaVersion).toBe(4);
    expect(record.images.map((image) => image.blobKey)).toEqual(['sets/set-1/images/0', 'sets/set-1/images/1']);
  });

  it('custom R26 an export that cannot find one image file fails naming it and writes nothing', async () => {
    const source = await storeWithTwoImageSet();
    await source.blobs.delete(source.projectId, 'sets/set-1/images/1');
    const out = collectingSink();
    const result = await exportProjectZip(source.store, source.projectId, out.sink);
    expect(!result.ok && result.error.message).toContain('sets/set-1/images/1');
    expect(out.writes()).toBe(0);
  });

  it('custom R26 a version 1 set is exported as a version 2 one-image set that keeps its returned.png', async () => {
    const entries = entriesOf(await exportedZip(await storeWithVersion1Set()));
    expect(Array.from(entries['blobs/sets/set-1/returned.png']!)).toEqual(IMAGE_0);
    const record = JSON.parse(new TextDecoder().decode(entries['sets/set-1.json']!)) as SavedSetRecord;
    expect(record.schemaVersion).toBe(4);
    expect(record).not.toHaveProperty('returnedImage');
    expect(record.images.map((image) => image.blobKey)).toEqual(['sets/set-1/returned.png']);
  });
});

describe('importing sets with several images', () => {
  it('custom R26 import stores every image of a two-image set under the set\'s new key, with the same bytes', async () => {
    const zip = await exportedZip(await storeWithTwoImageSet());
    const { target, project } = await importFresh(zip);
    const newSetId = project.setIds[0]!;
    expect(newSetId).not.toBe('set-1');
    const loaded = await target.store.loadSet(newSetId);
    if (!loaded.ok) throw new Error('set missing');
    expect(loaded.value.images.map((image) => image.blobKey)).toEqual([`sets/${newSetId}/images/0`, `sets/${newSetId}/images/1`]);
    expect(await blobBytes(await target.store.readBlob(project.id, `sets/${newSetId}/images/0`))).toEqual(IMAGE_0);
    expect(await blobBytes(await target.store.readBlob(project.id, `sets/${newSetId}/images/1`))).toEqual(IMAGE_1);
    expect(await target.blobs.list(project.id, 'sets/set-1/')).toEqual([]); // nothing under the old id
  });

  it('custom R26 import keeps what ties the images to the cameras: atlases, sheet requests and each camera\'s image', async () => {
    const zip = await exportedZip(await storeWithTwoImageSet());
    const { target, project } = await importFresh(zip);
    const loaded = await target.store.loadSet(project.setIds[0]!);
    const original = sampleTwoImageSet('set-1');
    expect(loaded.ok && loaded.value.atlases).toEqual(original.atlases);
    expect(loaded.ok && loaded.value.sheetRequests).toEqual(original.sheetRequests);
    expect(loaded.ok && loaded.value.cameras.map((camera) => camera.imageIndex)).toEqual([0, 0, 0, 1, 1, null]);
    expect(loaded.ok && loaded.value.images.map((image) => [image.sha256, image.width, image.height])).toEqual([['abc123', 1024, 1024], ['def456', 1024, 1536]]);
  });

  it('custom R26 a version 1 project zip (set record without images) imports as a one-image version 2 set with its returned.png under the new key', async () => {
    const entries = entriesOf(await exportedZip(await storeWithTwoImageSet()));
    const replaced = ['manifest.json', 'sets/set-1.json', 'blobs/sets/set-1/images/0', 'blobs/sets/set-1/images/1'];
    const files: Record<string, Uint8Array> = {
      'project.json': entries['project.json']!,
      'sets/set-1.json': encode(sampleStoredV1Set('set-1', 'id-1')),
      ...Object.fromEntries(Object.entries(entries).filter(([path]) => path !== 'project.json' && !replaced.includes(path))),
      'blobs/sets/set-1/returned.png': new Uint8Array(IMAGE_0),
    };
    const listed = { ...JSON.parse(new TextDecoder().decode(entries['manifest.json']!)), files: Object.entries(files).map(([path, content]) => ({ path, bytes: content.byteLength })) };
    const zip = zipSync({ 'manifest.json': encode(listed), ...files } as Zippable, { level: 0 });
    const { target, project } = await importFresh(zip);
    const newSetId = project.setIds[0]!;
    const loaded = await target.store.loadSet(newSetId);
    if (!loaded.ok) throw new Error('set missing');
    expect(loaded.value.schemaVersion).toBe(4);
    expect(loaded.value).not.toHaveProperty('returnedImage');
    expect(loaded.value.images.map((image) => image.blobKey)).toEqual([`sets/${newSetId}/returned.png`]);
    expect(await blobBytes(await target.store.readBlob(project.id, `sets/${newSetId}/returned.png`))).toEqual(IMAGE_0);
    expect(loaded.value.cameras.map((camera) => camera.imageIndex)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('custom R26 reidentifying gives every image of every set its set\'s new folder and leaves the other keys alone', () => {
    const first: SavedSetRecord = { ...sampleTwoImageSet('set-1'), schemaVersion: 4, projectId: 'zip-project' };
    const second: SavedSetRecord = { ...sampleTwoImageSet('set-2'), schemaVersion: 4, projectId: 'zip-project' };
    const { parts, mapKey } = reidentifyImport({ project: sampleProjectRecord({ id: 'zip-project' }), sets: [first, second], tiles: [] }, { projectId: 'new-project', setIds: new Map([['set-1', 'new-1'], ['set-2', 'new-2']]) });
    expect(parts.sets.map((set) => set.images.map((image) => image.blobKey))).toEqual([['sets/new-1/images/0', 'sets/new-1/images/1'], ['sets/new-2/images/0', 'sets/new-2/images/1']]);
    expect(mapKey('sets/set-2/images/1')).toBe('sets/new-2/images/1');
    expect(mapKey('sets/set-1/returned.png')).toBe('sets/new-1/returned.png');
    expect(first.images.map((image) => image.blobKey)).toEqual(['sets/set-1/images/0', 'sets/set-1/images/1']); // the given records are left as they were
  });
});

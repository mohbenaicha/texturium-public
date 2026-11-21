import { describe, expect, it } from 'vitest';
import type { GeneratedPictureInput } from '../../../src/projects/ProjectStore';
import { blobBytes, bytes, createTestStore, sampleNewProject } from './storeFixtures';

const input = (overrides: { width?: number; height?: number } = {}): GeneratedPictureInput => ({
  channel: 'normal',
  width: 1024,
  height: 1024,
  origin: { kind: 'generate', channel: 'normal', sourcePictureId: 'pic-src', detail: 3, modelId: 'gpt-image-2.5-sunburst' },
  ...overrides,
});

async function storeWithProject() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return test;
}

describe('saveGeneratedPicture stores a picture made by the generate step (normal-map R10)', () => {
  it('normal-map R10 writes one file, returns the record with its origin, and changes no slot', async () => {
    const { store, blobs } = await storeWithProject();
    const saved = await store.saveGeneratedPicture('id-1', bytes(9), input());
    if (!saved.ok) throw new Error(saved.error.message);
    expect(saved.value).toMatchObject({ channel: 'normal', width: 1024, height: 1024, origin: input().origin });
    expect(saved.value.blobKey).toBe(`pictures/${saved.value.id}.png`);
    expect(await blobBytes(await store.readBlob('id-1', saved.value.blobKey))).toEqual([9]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([saved.value.blobKey]);
    const loaded = await store.loadProject('id-1');
    expect(loaded.ok && loaded.value.pictures).toEqual([saved.value]);
    expect(loaded.ok && loaded.value.slots).toEqual([]);
  });

  it('normal-map R10 the size is kept as returned, not forced to the source size', async () => {
    const { store } = await storeWithProject();
    const saved = await store.saveGeneratedPicture('id-1', bytes(1), input({ width: 1536, height: 1536 }));
    expect(saved.ok && [saved.value.width, saved.value.height]).toEqual([1536, 1536]);
  });

  it('normal-map R10 a project that cannot be committed leaves no file and no record', async () => {
    const { store, blobs, database } = await storeWithProject();
    await database.run(['projects'], 'readwrite', (tx) => tx.remove('projects', 'id-1'));
    const saved = await store.saveGeneratedPicture('id-1', bytes(5), input());
    expect(saved.ok).toBe(false);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([]);
  });

  it('normal-map R11 a file that cannot be written is a failure with no record', async () => {
    const { store, blobs } = await storeWithProject();
    blobs.failNextWrite('quota-exceeded');
    const saved = await store.saveGeneratedPicture('id-1', bytes(5), input());
    expect(!saved.ok && saved.error.code).toBe('quota-exceeded');
    const loaded = await store.loadProject('id-1');
    expect(loaded.ok && loaded.value.pictures).toEqual([]);
  });

  it('normal-map R10 the previous normal picture stays in the project (Previously generated)', async () => {
    const { store } = await storeWithProject();
    const first = await store.saveGeneratedPicture('id-1', bytes(1), input());
    const second = await store.saveGeneratedPicture('id-1', bytes(2), input());
    const loaded = await store.loadProject('id-1');
    expect(loaded.ok && loaded.value.pictures.map((p) => p.id)).toEqual([first.ok ? first.value.id : '', second.ok ? second.value.id : '']);
  });
});

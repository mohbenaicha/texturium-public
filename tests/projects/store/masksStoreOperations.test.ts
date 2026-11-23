import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import type { ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';
import { masksBlobKey } from '../../../src/projects/records/projectMasksRecord';
import { blobBytes, bytes, createTestStore, sampleNewMaskSet, sampleNewProject } from './storeFixtures';

const masksRecord = (labelsId: string, overrides: Partial<ProjectMasksRecord> = {}): ProjectMasksRecord => ({
  setId: 'set-1', albedoPictureId: 'pic-1', size: 1024, labelsBlobKey: masksBlobKey(labelsId), roughPictureId: null, metalPictureId: null, componentIds: ['set-1#0', 'set-1#1'], createdAt: 1,
  core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [0, 1].map((label) => ({ label, name: 'n', description: 'd', location: 'l', defaultMaterial: 'Steel', top3: [], matchKind: 'generic' as const, material: 'Steel', rough: 0.5, metal: 0, height: 0 })) },
  ...overrides,
});

async function storeWithProject() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  return test;
}

const masksOf = async (store: Awaited<ReturnType<typeof storeWithProject>>['store']) => {
  const loaded = await store.loadProject('id-1');
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value.masks;
};

describe('saveMasks (mask-mode R13, R15)', () => {
  it('mask-mode R15 the first record stores the labels file and the record', async () => {
    const { store, blobs } = await storeWithProject();
    expect(await store.saveMasks('id-1', masksRecord('a'), bytes(1))).toEqual({ ok: true, value: undefined });
    expect(await masksOf(store)).toEqual(masksRecord('a'));
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('a')]);
  });

  it('mask-mode R15 a replacing record writes the new labels, then the record, then deletes the old labels', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveMasks('id-1', masksRecord('a'), bytes(1));
    expect(await store.saveMasks('id-1', masksRecord('b'), bytes(2))).toEqual({ ok: true, value: undefined });
    expect(await masksOf(store)).toEqual(masksRecord('b'));
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('b')]);
    expect(await blobBytes(await store.readBlob('id-1', masksBlobKey('b')))).toEqual([2]);
  });

  it('mask-mode R15 a new labels file that cannot be written leaves the old record and file', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveMasks('id-1', masksRecord('a'), bytes(1));
    blobs.failNextWrite('quota-exceeded');
    const result = await store.saveMasks('id-1', masksRecord('b'), bytes(2));
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect(await masksOf(store)).toEqual(masksRecord('a'));
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('a')]);
  });

  it('mask-mode R15 a record that cannot be committed removes the new file and keeps the old state', async () => {
    const { store, blobs, database } = await storeWithProject();
    await store.saveMasks('id-1', masksRecord('a'), bytes(1));
    await database.run(['projects'], 'readwrite', (tx) => tx.remove('projects', 'id-1'));
    const result = await store.saveMasks('id-1', masksRecord('b'), bytes(2));
    expect(result.ok).toBe(false);
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('a')]);
  });

  it('mask-mode R14 a record without labels changes the record only and keeps the labels file', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveMasks('id-1', masksRecord('a'), bytes(1));
    const rough = await store.saveGeneratedPicture('id-1', bytes(3), { channel: 'rough', width: 1024, height: 1024, origin: { kind: 'masks', setId: 'set-1' } });
    const metal = await store.saveGeneratedPicture('id-1', bytes(4), { channel: 'metal', width: 1024, height: 1024, origin: { kind: 'masks', setId: 'set-1' } });
    if (!rough.ok || !metal.ok) throw new Error('save failed');
    const edited = masksRecord('a', { roughPictureId: rough.value.id, metalPictureId: metal.value.id });
    expect(await store.saveMasks('id-1', edited)).toEqual({ ok: true, value: undefined });
    expect(await masksOf(store)).toEqual(edited);
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('a')]);
  });

  it('mask-mode R15 removing the record deletes its labels file', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveMasks('id-1', masksRecord('a'), bytes(1));
    expect(await store.saveMasks('id-1', null)).toEqual({ ok: true, value: undefined });
    expect(await masksOf(store)).toBeUndefined();
    expect(await blobs.list('id-1', 'masks/')).toEqual([]);
  });

  it('mask-mode R13 a record naming a labels file that is neither stored nor sent is refused', async () => {
    const { store } = await storeWithProject();
    const result = await store.saveMasks('id-1', masksRecord('a'));
    expect(!result.ok && result.error.code).toBe('corrupt');
    expect(await masksOf(store)).toBeUndefined();
  });

  it('mask-mode R22 an unknown project is not-found and writes nothing', async () => {
    const { store, blobs } = await storeWithProject();
    const result = await store.saveMasks('nope', masksRecord('a'), bytes(1));
    expect(!result.ok && result.error.code).toBe('not-found');
    expect(await blobs.list('nope', 'masks/')).toEqual([]);
  });
});

describe('markSetBaked (mask-mode R16)', () => {
  it('mask-mode R16 a masks bake marks the set ready and baked at its size and makes no picture', async () => {
    const { store } = await storeWithProject();
    await store.saveSet('id-1', sampleNewMaskSet('set-1'));
    expect(await store.markSetBaked('set-1', 2048)).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadSet('set-1');
    expect(loaded.ok && loaded.value).toMatchObject({ status: 'ready', baked: { sizePx: 2048 } });
    const project = await store.loadProject('id-1');
    expect(project.ok && project.value.pictures).toEqual([]);
  });

  it('mask-mode R16 an unknown set is not-found', async () => {
    const { store } = await storeWithProject();
    const result = await store.markSetBaked('nope', 1024);
    expect(!result.ok && result.error.code).toBe('not-found');
  });
});

describe('the owned pictures (mask-mode R14)', () => {
  const owned = { channel: 'rough' as const, width: 1024, height: 1024, origin: { kind: 'masks' as const, setId: 'set-1' } };

  it('mask-mode R14 saveGeneratedPicture stores a roughness picture with a masks origin', async () => {
    const { store } = await storeWithProject();
    const saved = await store.saveGeneratedPicture('id-1', bytes(7), owned);
    expect(saved.ok && saved.value).toMatchObject({ channel: 'rough', origin: { kind: 'masks', setId: 'set-1' } });
  });

  it('mask-mode R14 a rewrite keeps the id, the slots and the creation time and gives the picture a new file', async () => {
    const { store, blobs } = await storeWithProject();
    const saved = await store.saveGeneratedPicture('id-1', bytes(1), owned);
    if (!saved.ok) throw new Error('save failed');
    await store.applyPicture('id-1', saved.value.id, [{ materialIndex: 0, materialName: 'M0' }]);
    expect(await store.rewriteGeneratedPicture('id-1', saved.value.id, bytes(2))).toEqual({ ok: true, value: undefined });
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    const [after] = loaded.value.pictures;
    expect(after).toMatchObject({ id: saved.value.id, createdAt: saved.value.createdAt, channel: 'rough' });
    expect(after!.blobKey).not.toBe(saved.value.blobKey);
    expect(loaded.value.slots).toEqual([{ materialIndex: 0, materialName: 'M0', channel: 'rough', pictureId: saved.value.id }]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([after!.blobKey]);
    expect(await blobBytes(await store.readBlob('id-1', after!.blobKey))).toEqual([2]);
  });

  it('mask-mode R14 a rewrite whose file cannot be written leaves the old picture intact', async () => {
    const { store, blobs } = await storeWithProject();
    const saved = await store.saveGeneratedPicture('id-1', bytes(1), owned);
    if (!saved.ok) throw new Error('save failed');
    blobs.failNextWrite('quota-exceeded');
    const result = await store.rewriteGeneratedPicture('id-1', saved.value.id, bytes(2));
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    const loaded = await store.loadProject('id-1');
    expect(loaded.ok && loaded.value.pictures).toEqual([saved.value]);
    expect(await blobs.list('id-1', 'pictures/')).toEqual([saved.value.blobKey]);
  });

  it('mask-mode R14 a rewrite of a picture that was deleted is not-found and leaves no file', async () => {
    const { store, blobs } = await storeWithProject();
    const saved = await store.saveGeneratedPicture('id-1', bytes(1), owned);
    if (!saved.ok) throw new Error('save failed');
    await store.deletePictures('id-1', [saved.value.id]);
    const result = await store.rewriteGeneratedPicture('id-1', saved.value.id, bytes(2));
    expect(!result.ok && result.error.code).toBe('not-found');
    expect(await blobs.list('id-1', 'pictures/')).toEqual([]);
  });
});

describe('deleting a mask set keeps the masks (mask-mode R23)', () => {
  it('mask-mode R23 deleting the set the masks came from keeps the record and its labels file', async () => {
    const { store, blobs } = await storeWithProject();
    await store.saveSet('id-1', sampleNewMaskSet('set-1'));
    await store.saveMasks('id-1', masksRecord('a'), bytes(1));
    expect((await store.deleteSet('set-1')).ok).toBe(true);
    expect(await masksOf(store)).toEqual(masksRecord('a'));
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('a')]);
  });
});

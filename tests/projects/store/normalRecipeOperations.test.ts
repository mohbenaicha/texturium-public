import { describe, expect, it } from 'vitest';
import type { GeneratedPictureInput } from '../../../src/projects/ProjectStore';
import { storeFailure } from '../../../src/projects/storeError';
import { blobBytes, bytes, createTestStore, sampleNewProject } from './storeFixtures';

const DEFAULTS = { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 0 };
const normalInput: GeneratedPictureInput = { channel: 'normal', width: 1024, height: 1024, origin: { kind: 'generate', channel: 'normal', sourcePictureId: null, detail: 2, modelId: 'gemini-3-pro-image' } };

async function storeWithNormalPicture() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  const saved = await test.store.saveGeneratedPicture('id-1', bytes(9), normalInput);
  if (!saved.ok) throw new Error('save failed');
  const applied = await test.store.applyPicture('id-1', saved.value.id, [{ materialIndex: 0, materialName: 'Body' }]);
  if (!applied.ok) throw new Error('apply failed');
  return { ...test, pictureId: saved.value.id, pictureKey: saved.value.blobKey, createdAt: saved.value.createdAt };
}
type Fixture = Awaited<ReturnType<typeof storeWithNormalPicture>>;

async function projectOf(test: Fixture) {
  const loaded = await test.store.loadProject('id-1');
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value;
}
const attach = (test: Fixture, base = bytes(1, 2, 3), params = DEFAULTS) => test.store.attachNormalRecipe('id-1', { pictureId: test.pictureId, baseKind: 'normal', base, params });

describe('attachNormalRecipe (normal-reauthor R17, R19)', () => {
  it('normal-reauthor R17 stores the base blob under normals/ and a recipe with the given params; the picture is unchanged', async () => {
    const test = await storeWithNormalPicture();
    const result = await attach(test);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value).toMatchObject({ pictureId: test.pictureId, params: DEFAULTS });
    expect(result.value.baseBlobKey).toMatch(/^normals\/.+\.png$/);
    expect(await blobBytes(await test.store.readBlob('id-1', result.value.baseBlobKey))).toEqual([1, 2, 3]);
    const project = await projectOf(test);
    expect(project.normalRecipes).toEqual([result.value]);
    expect(project.pictures[0]!.blobKey).toBe(test.pictureKey);
    expect(await blobBytes(await test.store.readBlob('id-1', test.pictureKey))).toEqual([9]);
  });

  it('normal-reauthor R19 params are clamped on the way in', async () => {
    const test = await storeWithNormalPicture();
    const result = await attach(test, bytes(1), { slopeDeg: 500, seamRadius: -3, seamFlatten: 55.4, sharpness: 0 });
    expect(result.ok && result.value.params).toEqual({ slopeDeg: 80, seamRadius: 0, seamFlatten: 55, sharpness: 0 });
  });

  it('normal-reauthor R17 a base file that cannot be written stores no recipe and no file', async () => {
    const test = await storeWithNormalPicture();
    test.blobs.failNextWrite('quota-exceeded');
    const result = await attach(test);
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect((await projectOf(test)).normalRecipes).toBeUndefined();
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
  });

  it('normal-reauthor R19 a picture that does not exist is not-found and leaves no file', async () => {
    const test = await storeWithNormalPicture();
    const result = await test.store.attachNormalRecipe('id-1', { pictureId: 'ghost', baseKind: 'normal', base: bytes(1), params: DEFAULTS });
    expect(!result.ok && result.error.code).toBe('not-found');
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
  });

  it('normal-reauthor R19 a picture that already has a recipe is refused and its recipe and file stay', async () => {
    const test = await storeWithNormalPicture();
    const first = await attach(test);
    const second = await attach(test, bytes(7, 7));
    expect(!second.ok && second.error.code).toBe('corrupt');
    expect((await projectOf(test)).normalRecipes).toEqual([first.ok ? first.value : undefined]);
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([first.ok ? first.value.baseBlobKey : '']);
  });

  it('normal-reauthor R19 a picture that is not a generated normal map is refused', async () => {
    const test = await storeWithNormalPicture();
    const albedo = await test.store.saveGeneratedPicture('id-1', bytes(4), { channel: 'rough', width: 8, height: 8, origin: { kind: 'masks', setId: 'set-1' } });
    if (!albedo.ok) throw new Error('save failed');
    const result = await test.store.attachNormalRecipe('id-1', { pictureId: albedo.value.id, baseKind: 'normal', base: bytes(1), params: DEFAULTS });
    expect(!result.ok && result.error.code).toBe('corrupt');
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
  });
});

describe('saveNormalEdit (normal-reauthor R13, R16)', () => {
  it('normal-reauthor R13 with a recipe: new picture file under a new key, params updated, old file deleted, id and slots unchanged, base untouched', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test);
    if (!attached.ok) throw new Error('attach failed');
    const params = { slopeDeg: 60, seamRadius: 8, seamFlatten: 30, sharpness: 0 };
    const result = await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5, 5), params });
    expect(result).toEqual({ ok: true, value: 'saved' });
    const project = await projectOf(test);
    const picture = project.pictures[0]!;
    expect(picture.id).toBe(test.pictureId);
    expect(picture.blobKey).not.toBe(test.pictureKey);
    expect(picture.createdAt).toBe(test.createdAt);
    expect(project.slots).toEqual([{ materialIndex: 0, materialName: 'Body', channel: 'normal', pictureId: test.pictureId }]);
    expect(project.normalRecipes).toEqual([{ ...attached.value, params }]);
    expect(await blobBytes(await test.store.readBlob('id-1', picture.blobKey))).toEqual([5, 5]);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([picture.blobKey]);
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([attached.value.baseBlobKey]);
    expect(await blobBytes(await test.store.readBlob('id-1', attached.value.baseBlobKey))).toEqual([1, 2, 3]);
  });

  it('normal-reauthor R16 without a recipe, the base is stored with the recipe and the picture in one write', async () => {
    const test = await storeWithNormalPicture();
    const params = { slopeDeg: 45, seamRadius: 4, seamFlatten: 0, sharpness: 0 };
    const result = await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params, base: bytes(9) }); // the base is the picture as stored
    expect(result).toEqual({ ok: true, value: 'saved' });
    const project = await projectOf(test);
    expect(project.normalRecipes).toHaveLength(1);
    expect(project.normalRecipes![0]).toMatchObject({ pictureId: test.pictureId, params });
    expect(await blobBytes(await test.store.readBlob('id-1', project.normalRecipes![0]!.baseBlobKey))).toEqual([9]);
    expect(await blobBytes(await test.store.readBlob('id-1', project.pictures[0]!.blobKey))).toEqual([5]);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([project.pictures[0]!.blobKey]);
  });

  it('normal-reauthor R16 without a recipe and without a base is corrupt and writes nothing', async () => {
    const test = await storeWithNormalPicture();
    const result = await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS });
    expect(!result.ok && result.error.code).toBe('corrupt');
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([test.pictureKey]);
  });

  it('normal-reauthor R13 a later write copies no base: with a recipe, a supplied base is ignored', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test);
    await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS, base: bytes(0, 0) });
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([attached.ok ? attached.value.baseBlobKey : '']);
  });

  it('normal-reauthor I12 a picture that no longer exists answers gone and writes nothing', async () => {
    const test = await storeWithNormalPicture();
    const result = await test.store.saveNormalEdit('id-1', { pictureId: 'ghost', png: bytes(5), params: DEFAULTS, base: bytes(1) });
    expect(result).toEqual({ ok: true, value: 'gone' });
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([test.pictureKey]);
  });

  it('normal-reauthor R13 a picture file that cannot be written leaves the old picture and the old params', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    test.blobs.failNextWrite('quota-exceeded');
    const result = await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: { slopeDeg: 70, seamRadius: 1, seamFlatten: 1, sharpness: 0 } });
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    const project = await projectOf(test);
    expect(project.pictures[0]!.blobKey).toBe(test.pictureKey);
    expect(project.normalRecipes![0]!.params).toEqual(DEFAULTS);
    expect(await blobBytes(await test.store.readBlob('id-1', test.pictureKey))).toEqual([9]);
  });

  it('normal-reauthor R13 a base file that cannot be written (first write of an adopted picture) leaves the old picture, no recipe, no stray file', async () => {
    const test = await storeWithNormalPicture();
    test.blobs.failNextWrite('quota-exceeded');
    const result = await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS, base: bytes(9) });
    expect(!result.ok && result.error.code).toBe('quota-exceeded');
    expect((await projectOf(test)).normalRecipes).toBeUndefined();
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([test.pictureKey]);
  });

  it('normal-reauthor R13 an old file that cannot be deleted does not fail the write; the stray is swept on the next open', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    const realDelete = test.blobs.delete.bind(test.blobs);
    test.blobs.delete = async () => storeFailure('storage-unavailable', 'no');
    const result = await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS });
    test.blobs.delete = realDelete;
    expect(result).toEqual({ ok: true, value: 'saved' });
    expect(await test.blobs.list('id-1', 'pictures/')).toHaveLength(2);
    expect(await test.store.sweepOrphanPictures('id-1')).toEqual({ ok: true, value: { deleted: 1 } });
    expect(await test.blobs.list('id-1', 'pictures/')).toHaveLength(1);
  });

  it('normal-reauthor R19 params are clamped on the way in', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: { slopeDeg: 1, seamRadius: 99, seamFlatten: 101, sharpness: 0 } });
    expect((await projectOf(test)).normalRecipes![0]!.params).toEqual({ slopeDeg: 5, seamRadius: 16, seamFlatten: 100, sharpness: 0 });
  });
});

describe('deleting a normal picture with a recipe (normal-reauthor R17, I12)', () => {
  it('normal-reauthor R17 deletePictures removes the recipe in the same commit and the base file and the picture file after', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    const result = await test.store.deletePictures('id-1', [test.pictureId]);
    expect(result).toEqual({ ok: true, value: { deleted: 1 } });
    const project = await projectOf(test);
    expect(project.pictures).toEqual([]);
    expect(project.normalRecipes).toBeUndefined();
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([]);
  });

  it('normal-reauthor R17 a picture without a recipe deletes as before', async () => {
    const test = await storeWithNormalPicture();
    expect(await test.store.deletePictures('id-1', [test.pictureId])).toEqual({ ok: true, value: { deleted: 1 } });
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([]);
  });

  it('normal-reauthor I12 a write that runs behind the delete answers gone and nothing comes back', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    const [deleted, written] = await Promise.all([
      test.store.deletePictures('id-1', [test.pictureId]),
      test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS }),
    ]);
    expect(deleted.ok).toBe(true);
    expect(written).toEqual({ ok: true, value: 'gone' });
    const project = await projectOf(test);
    expect([project.pictures, project.normalRecipes]).toEqual([[], undefined]);
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([]);
  });

  it('normal-reauthor I12 a write that runs before the delete is removed by it', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    const [written, deleted] = await Promise.all([
      test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS }),
      test.store.deletePictures('id-1', [test.pictureId]),
    ]);
    expect(written).toEqual({ ok: true, value: 'saved' });
    expect(deleted.ok).toBe(true);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([]);
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
  });
});

describe('the recipe invariants (normal-reauthor I1, I2, I10, I11)', () => {
  it('normal-reauthor I1 any mix of attaching and saving leaves one recipe for the picture', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: { ...DEFAULTS, slopeDeg: 60 } });
    expect((await attach(test)).ok).toBe(false);
    await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(6), params: DEFAULTS, base: bytes(7) });
    const recipes = (await projectOf(test)).normalRecipes ?? [];
    expect(recipes.map((recipe) => recipe.pictureId)).toEqual([test.pictureId]);
  });

  it('normal-reauthor I1 a first save of an adopted picture makes exactly one recipe, and a second first-save attempt does not make another', async () => {
    const test = await storeWithNormalPicture();
    await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(5), params: DEFAULTS, base: bytes(8) });
    await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(6), params: DEFAULTS, base: bytes(9) });
    expect((await projectOf(test)).normalRecipes).toHaveLength(1);
    expect(await test.blobs.list('id-1', 'normals/')).toHaveLength(1);
  });

  it('normal-reauthor I2 the base file keeps its key and its bytes through any number of edits', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test, bytes(4, 5, 6));
    if (!attached.ok) throw new Error('attach failed');
    for (const slopeDeg of [10, 80, 45, 20]) await test.store.saveNormalEdit('id-1', { pictureId: test.pictureId, png: bytes(slopeDeg), params: { ...DEFAULTS, slopeDeg } });
    expect((await projectOf(test)).normalRecipes![0]!.baseBlobKey).toBe(attached.value.baseBlobKey);
    expect(await blobBytes(await test.store.readBlob('id-1', attached.value.baseBlobKey))).toEqual([4, 5, 6]);
  });

  it('normal-reauthor I10 a delete whose base file will not go leaves no recipe, only a stray file that the sweep removes', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    const realDelete = test.blobs.delete.bind(test.blobs);
    test.blobs.delete = async (projectId, key) => (key.startsWith('normals/') ? storeFailure('storage-unavailable', 'no') : realDelete(projectId, key));
    const result = await test.store.deletePictures('id-1', [test.pictureId]);
    test.blobs.delete = realDelete;
    expect(result.ok).toBe(false);
    expect((await projectOf(test)).normalRecipes).toBeUndefined();
    expect(await test.blobs.list('id-1', 'normals/')).toHaveLength(1);
    await test.store.sweepOrphanPictures('id-1');
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
  });

  it('normal-reauthor I10 deleting the project leaves no base file', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    expect((await test.store.deleteProjects(['id-1'])).ok).toBe(true);
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
  });

  it('normal-reauthor I11 a base file lost from a stored project leaves the recipe in the record: the project still opens', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test);
    if (!attached.ok) throw new Error('attach failed');
    await test.blobs.delete('id-1', attached.value.baseBlobKey);
    expect((await projectOf(test)).normalRecipes).toEqual([attached.value]);
    expect(await test.store.readBlob('id-1', attached.value.baseBlobKey)).toBeNull();
  });
});

describe('Generate UV and the sweep (normal-reauthor R18, R19)', () => {
  const MESH = { id: 'mesh-2', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'generated' as const };

  it('normal-reauthor R18 replacing the model with the slots cleared removes every recipe and base file; the pictures stay', async () => {
    const test = await storeWithNormalPicture();
    await attach(test);
    await test.blobs.put('id-1', 'model-new.glb', bytes(9));
    expect((await test.store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: MESH })).ok).toBe(true);
    const project = await projectOf(test);
    expect(project.normalRecipes).toBeUndefined();
    expect(project.pictures.map((picture) => picture.id)).toEqual([test.pictureId]);
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
    expect(await blobBytes(await test.store.readBlob('id-1', test.pictureKey))).toEqual([9]);
  });

  it('normal-reauthor R18 a model replacement that keeps the slots (mesh edit Apply) keeps the recipes and base files', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test);
    await test.blobs.put('id-1', 'model-edited.glb', bytes(9));
    await test.store.replaceProjectModel('id-1', { modelBlobKey: 'model-edited.glb', mesh: MESH, slots: 'keep' });
    expect((await projectOf(test)).normalRecipes).toEqual([attached.ok ? attached.value : undefined]);
    expect(await test.blobs.list('id-1', 'normals/')).toHaveLength(1);
  });

  it('normal-reauthor R19 the sweep removes base files no recipe names and keeps the ones it does', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test);
    await test.blobs.put('id-1', 'normals/stray.png', bytes(1));
    expect(await test.store.sweepOrphanPictures('id-1')).toEqual({ ok: true, value: { deleted: 1 } });
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([attached.ok ? attached.value.baseBlobKey : '']);
    expect(await test.blobs.list('id-1', 'pictures/')).toEqual([test.pictureKey]);
  });
});

describe('saveProject keeps the store-owned recipes (normal-reauthor R19)', () => {
  it('normal-reauthor R19 saving a copy of the project read before the recipe was attached does not drop the recipe', async () => {
    const test = await storeWithNormalPicture();
    const stale = await projectOf(test);
    const attached = await attach(test);
    if (!attached.ok) throw new Error(attached.error.message);
    const saved = await test.store.saveProject({ ...stale, name: 'Renamed' });
    expect(saved.ok).toBe(true);
    const after = await projectOf(test);
    expect(after.name).toBe('Renamed');
    expect(after.normalRecipes).toEqual([attached.value]);
  });

  it('normal-reauthor R19 a caller cannot invent or change recipes through saveProject', async () => {
    const test = await storeWithNormalPicture();
    const attached = await attach(test);
    if (!attached.ok) throw new Error(attached.error.message);
    const current = await projectOf(test);
    await test.store.saveProject({ ...current, normalRecipes: [{ ...attached.value, params: { slopeDeg: 10, seamRadius: 0, seamFlatten: 0, sharpness: 0 } }] });
    expect((await projectOf(test)).normalRecipes).toEqual([attached.value]);
  });
});

describe('height recipes in the store (normal-height-edit R13, R14)', () => {
  const SHARP = { slopeDeg: 45, seamRadius: 4, seamFlatten: 100, sharpness: 1.25 };
  const attachKind = (test: Fixture, baseKind: 'height' | 'normal') => test.store.attachNormalRecipe('id-1', { pictureId: test.pictureId, base: bytes(1, 2, 3), baseKind, params: SHARP });

  it('normal-height-edit R14 a height recipe keeps its sharpness, and a normal recipe stores 0 whatever it was given', async () => {
    const height = await storeWithNormalPicture();
    const attached = await attachKind(height, 'height');
    expect(attached.ok && attached.value).toMatchObject({ baseKind: 'height', params: SHARP });
    const normal = await storeWithNormalPicture();
    const other = await attachKind(normal, 'normal');
    expect(other.ok && other.value).toMatchObject({ baseKind: 'normal', params: { ...SHARP, sharpness: 0 } });
    expect((await projectOf(height)).normalRecipes?.[0]).toMatchObject({ baseKind: 'height', params: { sharpness: 1.25 } });
  });

  it('normal-height-edit R13 saving an edit keeps the sharpness of a height recipe and forces 0 for a picture without a height', async () => {
    const height = await storeWithNormalPicture();
    await attachKind(height, 'height');
    await height.store.saveNormalEdit('id-1', { pictureId: height.pictureId, png: bytes(5), params: { ...SHARP, sharpness: 0.5 } });
    expect((await projectOf(height)).normalRecipes?.[0]).toMatchObject({ baseKind: 'height', params: { sharpness: 0.5 } });
    const adopted = await storeWithNormalPicture();
    await adopted.store.saveNormalEdit('id-1', { pictureId: adopted.pictureId, png: bytes(5), params: SHARP, base: bytes(9) });
    expect((await projectOf(adopted)).normalRecipes?.[0]).toMatchObject({ baseKind: 'normal', params: { sharpness: 0 } });
  });

  it('normal-height-edit R13 Generate UV deletes the base height of a height recipe for good; the picture stays', async () => {
    const test = await storeWithNormalPicture();
    await attachKind(test, 'height');
    await test.blobs.put('id-1', 'model-new.glb', bytes(9));
    await test.store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: { id: 'mesh-2', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'generated' as const } });
    expect((await projectOf(test)).normalRecipes).toBeUndefined();
    expect(await test.blobs.list('id-1', 'normals/')).toEqual([]);
    expect((await projectOf(test)).pictures.map((picture) => picture.id)).toEqual([test.pictureId]);
  });
});

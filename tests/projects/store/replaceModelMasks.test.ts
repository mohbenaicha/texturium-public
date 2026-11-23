import { describe, expect, it } from 'vitest';
import { paletteFor } from '../../../src/materialMasks';
import { masksBlobKey, type ProjectMasksRecord } from '../../../src/projects/records/projectMasksRecord';
import { bytes, createTestStore, sampleNewProject } from './storeFixtures';

const record = (labelsId: string): ProjectMasksRecord => ({
  setId: 'set-1', albedoPictureId: null, size: 1024, labelsBlobKey: masksBlobKey(labelsId), roughPictureId: null, metalPictureId: null, createdAt: 1, componentIds: ['set-1#0', 'set-1#1'],
  core: { source: 'model', palette: paletteFor(2), feather: 1, rows: [0, 1].map((label) => ({ label, name: 'n', description: 'd', location: 'l', defaultMaterial: 'Steel', top3: [], matchKind: 'generic' as const, material: 'Steel', rough: 0.4, metal: 1, height: 0 })) },
});
const MESH = { id: 'mesh-2', name: 'plate', vertexCount: 10, triangleCount: 4, uvSource: 'generated' as const };

async function storeWithMasks() {
  const test = await createTestStore();
  const created = await test.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  const saved = await test.store.saveMasks('id-1', record('a'), bytes(1));
  if (!saved.ok) throw new Error('saveMasks failed');
  return test;
}
const masksOf = async (store: Awaited<ReturnType<typeof storeWithMasks>>['store']) => {
  const loaded = await store.loadProject('id-1');
  if (!loaded.ok) throw new Error('load failed');
  return loaded.value.masks;
};

describe('Generate UV removes the masks record (mask-mode R26)', () => {
  it('mask-mode R26 replacing the model with the slots cleared (a re-unwrap) removes the masks record and its labels blob', async () => {
    const { store, blobs } = await storeWithMasks();
    await blobs.put('id-1', 'model-new.glb', bytes(9));
    const result = await store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: MESH });
    expect(result.ok).toBe(true);
    expect(await masksOf(store)).toBeUndefined();
    expect(await blobs.list('id-1', 'masks/')).toEqual([]);
  });

  it('mask-mode R26 a model replacement that keeps the slots (mesh edit Apply, same UV layout) keeps the masks record and its blob', async () => {
    const { store, blobs } = await storeWithMasks();
    await blobs.put('id-1', 'model-edited.glb', bytes(9));
    const result = await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edited.glb', mesh: MESH, slots: 'keep' });
    expect(result.ok).toBe(true);
    expect((await masksOf(store))?.labelsBlobKey).toBe(masksBlobKey('a'));
    expect(await blobs.list('id-1', 'masks/')).toEqual([masksBlobKey('a')]);
  });

  it('mask-mode R26 a project without masks is unchanged by a re-unwrap', async () => {
    const test = await createTestStore();
    await test.store.createProject(sampleNewProject());
    await test.blobs.put('id-1', 'model-new.glb', bytes(9));
    expect((await test.store.replaceProjectModel('id-1', { modelBlobKey: 'model-new.glb', mesh: MESH })).ok).toBe(true);
    expect(await masksOf(test.store)).toBeUndefined();
  });

  it('mask-mode R26 the owned roughness and metal pictures are cleared from their slots with every other override and stay as pictures', async () => {
    const { store } = await storeWithMasks();
    const before = await store.loadProject('id-1');
    if (!before.ok) throw new Error('load failed');
    await store.replaceProjectModel('id-1', { modelBlobKey: before.value.modelBlobKey, mesh: MESH });
    const after = await store.loadProject('id-1');
    expect(after.ok && after.value.slots).toEqual([]);
    expect(after.ok && after.value.pictures).toEqual(before.value.pictures);
  });
});

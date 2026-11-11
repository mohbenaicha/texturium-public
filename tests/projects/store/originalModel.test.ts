import { describe, expect, it } from 'vitest';
import { exportProjectZip } from '../../../src/projects/zip/exportProjectZip';
import { importProjectZip } from '../../../src/projects/zip/importProjectZip';
import { referencedBlobKeys } from '../../../src/projects/zip/referencedBlobKeys';
import { reidentifyImport } from '../../../src/projects/zip/reidentifyImport';
import { readProjectRecord } from '../../../src/projects/records/readProjectRecord';
import { sampleProjectRecord } from '../projectFixtures';
import { collectingSink, streamOf } from '../zip/zipFixtures';
import { blobBytes, bytes, createTestStore, sampleNewProject, type TestStore } from './storeFixtures';

const importing = (target: TestStore, zip: Uint8Array) => importProjectZip(target.store, streamOf(zip), undefined, { newId: () => 'imported-1' });

async function projectWithEdit() {
  const fixture = await createTestStore();
  const created = await fixture.store.createProject(sampleNewProject());
  if (!created.ok) throw new Error('create failed');
  await fixture.store.writeBlob('id-1', 'model-edit-a.glb', bytes(7, 7));
  return { ...fixture, mesh: created.value.mesh };
}

describe('R26 the project record keeps the original model', () => {
  it('R26 the first replace with an original key stores it, and slots stay when asked', async () => {
    const { store, mesh } = await projectWithEdit();
    const loaded = await store.loadProject('id-1');
    if (!loaded.ok) throw new Error('load failed');
    await store.saveProject({ ...loaded.value, generate: loaded.value.generate });
    const replaced = await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    expect(replaced.ok).toBe(true);
    const after = await store.loadProject('id-1');
    expect(after.ok && after.value).toMatchObject({ modelBlobKey: 'model-edit-a.glb', originalModelBlobKey: 'model.glb' });
  });

  it('R25 slots: keep leaves the texture slots as they were; the default still clears them', async () => {
    const { store, mesh, database } = await projectWithEdit();
    const stored = await store.loadProject('id-1');
    if (!stored.ok) throw new Error('load failed');
    const withSlot = sampleProjectRecord({ ...stored.value, pictures: sampleProjectRecord().pictures, slots: sampleProjectRecord().slots });
    await database.run(['projects'], 'readwrite', (tx) => tx.put('projects', withSlot));
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    const kept = await store.loadProject('id-1');
    expect(kept.ok && kept.value.slots).toHaveLength(1);
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model.glb', mesh });
    const cleared = await store.loadProject('id-1');
    expect(cleared.ok && cleared.value.slots).toEqual([]);
  });

  it('R26 a record loaded before the first Apply cannot erase the original when it is saved', async () => {
    const { store, mesh } = await projectWithEdit();
    const stale = await store.loadProject('id-1');
    if (!stale.ok) throw new Error('load failed');
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    await store.saveProject({ ...stale.value, name: 'Renamed' });
    const after = await store.loadProject('id-1');
    expect(after.ok && after.value).toMatchObject({ name: 'Renamed', originalModelBlobKey: 'model.glb' });
  });

  it('R26 a second Apply replaces the earlier edited file and keeps the same original', async () => {
    const { store, blobs, mesh } = await projectWithEdit();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    await store.writeBlob('id-1', 'model-edit-b.glb', bytes(8));
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-b.glb', mesh, slots: 'keep' });
    const after = await store.loadProject('id-1');
    expect(after.ok && after.value).toMatchObject({ modelBlobKey: 'model-edit-b.glb', originalModelBlobKey: 'model.glb' });
    expect(await blobs.list('id-1')).not.toContain('model-edit-a.glb');
    expect(await blobs.list('id-1')).toContain('model.glb');
  });

  it('R26 restoring points at the original, clears it and deletes the edited file it leaves', async () => {
    const { store, blobs, mesh } = await projectWithEdit();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    const restored = await store.replaceProjectModel('id-1', { modelBlobKey: 'model.glb', mesh, slots: 'keep', originalModelBlobKey: null });
    expect(restored.ok).toBe(true);
    const after = await store.loadProject('id-1');
    expect(after.ok && after.value.modelBlobKey).toBe('model.glb');
    expect(after.ok && after.value.originalModelBlobKey).toBeUndefined();
    expect(await blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R26 restoring also deletes a Generate UV model made after the edit', async () => {
    const { store, blobs, mesh } = await projectWithEdit();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    await store.writeBlob('id-1', 'model-uv.glb', bytes(5));
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-uv.glb', mesh });
    expect(await blobs.list('id-1')).not.toContain('model-edit-a.glb');
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model.glb', mesh, slots: 'keep', originalModelBlobKey: null });
    expect(await blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R26 the original file is never deleted by a replace', async () => {
    const { store, blobs, mesh } = await projectWithEdit();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    await store.writeBlob('id-1', 'model-uv.glb', bytes(5));
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-uv.glb', mesh });
    expect(await blobBytes(await blobs.get('id-1', 'model.glb'))).toEqual([1, 2, 3, 4]);
  });

  it('R26 a failed replace deletes nothing', async () => {
    const { store, blobs, mesh } = await projectWithEdit();
    const failed = await store.replaceProjectModel('nope', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    expect(failed.ok).toBe(false);
    expect(await blobs.list('id-1')).toContain('model-edit-a.glb');
  });
});

describe('R29 the original travels with the project', () => {
  it('R29 a stored record reads its original key, and a record without one reads fine', () => {
    const record = sampleProjectRecord({ originalModelBlobKey: 'model.glb' });
    expect(readProjectRecord(JSON.parse(JSON.stringify(record))).originalModelBlobKey).toBe('model.glb');
    const plain = sampleProjectRecord();
    expect(readProjectRecord(JSON.parse(JSON.stringify(plain))).originalModelBlobKey).toBeUndefined();
  });

  it('R29 the zip lists the original file among the referenced files', () => {
    const project = sampleProjectRecord({ modelBlobKey: 'model-edit-a.glb', originalModelBlobKey: 'model.glb' });
    expect(referencedBlobKeys(project, [])).toEqual(expect.arrayContaining(['model-edit-a.glb', 'model.glb']));
  });

  it('R29 re-identifying an import maps the original key like the model key', () => {
    const project = sampleProjectRecord({ originalModelBlobKey: 'model.glb' });
    const { parts } = reidentifyImport({ project, sets: [], tiles: [] }, { projectId: 'new', setIds: new Map() });
    expect(parts.project.originalModelBlobKey).toBe('model.glb');
  });

  it('R29 export then import of an edited project brings the original file along', async () => {
    const { store, mesh } = await projectWithEdit();
    await store.replaceProjectModel('id-1', { modelBlobKey: 'model-edit-a.glb', mesh, slots: 'keep', originalModelBlobKey: 'model.glb' });
    const out = collectingSink();
    await exportProjectZip(store, 'id-1', out.sink);
    const target = await createTestStore();
    const result = await importing(target, out.bytes());
    if (!result.ok) throw new Error('import failed');
    expect(result.value).toMatchObject({ modelBlobKey: 'model-edit-a.glb', originalModelBlobKey: 'model.glb' });
    expect(await blobBytes(await target.store.readBlob(result.value.id, 'model.glb'))).toEqual([1, 2, 3, 4]);
    expect(await blobBytes(await target.store.readBlob(result.value.id, 'model-edit-a.glb'))).toEqual([7, 7]);
  });
});

import { BoxGeometry, Matrix4, Mesh, MeshStandardMaterial, Scene } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { applyMeshEdits, type ApplyDeps } from '../../../src/meshEdit/apply/applyMeshEdits';
import { restoreOriginalModel } from '../../../src/meshEdit/apply/restoreOriginalModel';
import { createEditSession, type EditSession } from '../../../src/meshEdit/view/editCommands';
import { loadModel } from '../../../src/projection/engine';
import { exportSceneGlb } from '../../../src/viewport/exportSceneGlb';
import { loadModelAsset, type ModelAsset } from '../../../src/viewport/loadModelAsset';
import { createTestStore, sampleNewProject, type TestStore } from '../../projects/store/storeFixtures';
import { sampleProjectRecord } from '../../projects/projectFixtures';
import { installNodeFileReader } from '../../support/installNodeFileReader';

beforeAll(installNodeFileReader);

async function twoBoxGlb(): Promise<ArrayBuffer> {
  const scene = new Scene();
  const near = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ name: 'Skin' }));
  const far = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial({ name: 'Metal' }));
  far.position.x = 10;
  scene.add(near, far);
  return (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
}

interface Fixture {
  fixture: TestStore;
  asset: ModelAsset;
  session: EditSession;
  deps: ApplyDeps;
}

async function openProject(overrides: Partial<ApplyDeps> = {}): Promise<Fixture> {
  const glb = await twoBoxGlb();
  const model = await loadModel(glb.slice(0));
  if (!model.ok) throw new Error('model failed');
  const fixture = await createTestStore();
  const created = await fixture.store.createProject(sampleNewProject({ model: new Blob([glb]), mesh: model.value.meshRecord }));
  if (!created.ok) throw new Error('create failed');
  const loaded = await loadModelAsset(glb.slice(0));
  if (!loaded.ok) throw new Error('asset failed');
  const opened = createEditSession(loaded.value, { onChange: () => undefined });
  if (!opened.ok) throw new Error('session refused');
  let counter = 0;
  const deps: ApplyDeps = {
    store: fixture.store,
    loadModelAsset,
    exportScene: exportSceneGlb,
    session: opened.value,
    newId: () => `e${++counter}`,
    ...overrides,
  };
  return { fixture, asset: loaded.value, session: opened.value, deps };
}

describe('R24 Apply with nothing changed', () => {
  it('R24 closes without writing anything', async () => {
    const { fixture, deps } = await openProject();
    const result = await applyMeshEdits('id-1', deps);
    expect(result).toMatchObject({ ok: true, value: { changed: false } });
    expect(await fixture.blobs.list('id-1')).toEqual(['model.glb']);
  });
});

describe('R25 R26 Apply with changes', () => {
  it('R25 stores a new model file, points the project at it and keeps the old one as the original', async () => {
    const { fixture, session, deps } = await openProject();
    session.hide([1]);
    const result = await applyMeshEdits('id-1', deps);
    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.changed).toBe(true);
    expect(result.value.project).toMatchObject({ modelBlobKey: 'model-edit-e1.glb', originalModelBlobKey: 'model.glb' });
    expect((await fixture.blobs.list('id-1')).sort()).toEqual(['model-edit-e1.glb', 'model.glb']);
  });

  it('R25 the mesh record takes the counts of the visible model', async () => {
    const { session, deps } = await openProject();
    session.hide([1]);
    const result = await applyMeshEdits('id-1', deps);
    expect(result.ok && result.value.project.mesh.triangleCount).toBe(12); // one of the two boxes is hidden
  });

  it('R25 the stored file loads again with the hidden box left out and the other one moved', async () => {
    const { fixture, session, deps } = await openProject();
    session.hide([1]);
    session.select('replace', [2]);
    session.beginTransform();
    session.previewTransform(new Matrix4().makeTranslation(0, 5, 0));
    session.commitTransform();
    await applyMeshEdits('id-1', deps);
    const bytes = await (await fixture.store.readBlob('id-1', 'model-edit-e1.glb'))!.arrayBuffer();
    const visible = await loadModel(bytes.slice(0));
    expect(visible.ok && visible.value.meshRecord.triangleCount).toBe(12);
    if (visible.ok) {
      visible.value.geometry.computeBoundingBox();
      expect(visible.value.geometry.boundingBox!.min.y).toBeCloseTo(4.5, 4);
    }
    const everything = await loadModelAsset(bytes.slice(0), { includeHidden: true });
    expect(everything.ok && everything.value.meshes.reduce((sum, record) => sum + record.full.index!.count / 3, 0)).toBe(24);
  });

  it('R25 texture slots and pictures are kept', async () => {
    const { fixture, session, deps } = await openProject();
    const stored = await fixture.store.loadProject('id-1');
    if (!stored.ok) throw new Error('load failed');
    const { pictures, slots } = sampleProjectRecord();
    await fixture.database.run(['projects'], 'readwrite', (tx) => tx.put('projects', { ...stored.value, pictures, slots }));
    session.hide([1]);
    const result = await applyMeshEdits('id-1', deps);
    expect(result.ok && result.value.project.slots).toHaveLength(1);
    expect(result.ok && result.value.project.pictures).toHaveLength(1);
  });

  it('R26 a second Apply keeps the first original and removes the earlier edited file', async () => {
    const { fixture, session, deps } = await openProject();
    session.hide([1]);
    await applyMeshEdits('id-1', deps);
    session.select('replace', [2]);
    session.beginTransform();
    session.previewTransform(new Matrix4().makeTranslation(1, 0, 0));
    session.commitTransform();
    const second = await applyMeshEdits('id-1', deps);
    if (!second.ok) throw new Error(second.error.message);
    expect(second.value.project).toMatchObject({ modelBlobKey: 'model-edit-e2.glb', originalModelBlobKey: 'model.glb' });
    expect((await fixture.blobs.list('id-1')).sort()).toEqual(['model-edit-e2.glb', 'model.glb']);
  });

  it('R25 a store failure after the file was written deletes the file and leaves the project as it was', async () => {
    const base = await openProject();
    const failing: ApplyDeps['store'] = { ...base.fixture.store, replaceProjectModel: async () => ({ ok: false as const, error: { code: 'storage-unavailable' as const, message: 'No storage.' } }) };
    base.session.hide([1]);
    const result = await applyMeshEdits('id-1', { ...base.deps, store: failing });
    expect(result).toMatchObject({ ok: false, error: { code: 'store-failed', message: 'No storage.' } });
    expect(await base.fixture.blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R25 an extension the exporter cannot keep refuses the save and writes nothing', async () => {
    const base = await openProject({ exportScene: async () => ({ ok: false, error: { code: 'export-failed', message: 'x' }, lostExtensions: ['KHR_materials_clearcoat'] }) });
    base.session.hide([1]);
    const result = await applyMeshEdits('id-1', base.deps);
    expect(result).toMatchObject({ ok: false, error: { code: 'extension-lost' } });
    expect(!result.ok && result.error.message).toContain('KHR_materials_clearcoat');
    expect(await base.fixture.blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R25 an exporter failure is reported and nothing is written', async () => {
    const base = await openProject({ exportScene: async () => ({ ok: false, error: { code: 'export-failed', message: 'It broke.' }, lostExtensions: [] }) });
    base.session.hide([1]);
    expect(await applyMeshEdits('id-1', base.deps)).toMatchObject({ ok: false, error: { code: 'export-failed', message: 'It broke.' } });
    expect(await base.fixture.blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R25 the exported file is not read back: the stored model is parsed once, for the scratch copy', async () => {
    const base = await openProject();
    base.session.hide([1]);
    let loads = 0;
    const counting: ApplyDeps['loadModelAsset'] = async (glb, options) => {
      loads += 1;
      return loadModelAsset(glb, options);
    };
    expect((await applyMeshEdits('id-1', { ...base.deps, loadModelAsset: counting })).ok).toBe(true);
    expect(loads).toBe(1);
  });

  it('R25 the export is asked to carry the file\'s own pictures over as they are', async () => {
    const base = await openProject();
    base.session.hide([1]);
    const seen: unknown[] = [];
    const watching: ApplyDeps['exportScene'] = async (scene, source, options) => {
      seen.push(options);
      return exportSceneGlb(scene, source, options);
    };
    expect((await applyMeshEdits('id-1', { ...base.deps, exportScene: watching })).ok).toBe(true);
    expect(seen).toEqual([{ keepSourceImages: true }]);
  });

  it('R25 the counts in the mesh record are the ones the engine gives for the stored file', async () => {
    const { fixture, session, deps } = await openProject();
    session.hide([1]);
    session.select('replace', [2]);
    session.beginTransform();
    session.previewTransform(new Matrix4().makeTranslation(0, 5, 0));
    session.commitTransform();
    const result = await applyMeshEdits('id-1', deps);
    if (!result.ok) throw new Error(result.error.message);
    const bytes = await (await fixture.store.readBlob('id-1', 'model-edit-e1.glb'))!.arrayBuffer();
    const engine = await loadModel(bytes.slice(0));
    if (!engine.ok) throw new Error('engine refused');
    expect(result.value.project.mesh).toMatchObject({ vertexCount: engine.value.meshRecord.vertexCount, triangleCount: engine.value.meshRecord.triangleCount });
  });

  it('R25 the scratch copy still holds its meshes when it is disposed, so its materials and pictures are freed', async () => {
    const base = await openProject();
    base.session.hide([1]);
    const childrenWhenDisposed: number[] = [];
    const watching: ApplyDeps['loadModelAsset'] = async (glb, options) => {
      const result = await loadModelAsset(glb, options);
      if (result.ok && options?.includeHidden && childrenWhenDisposed.length === 0) {
        const dispose = result.value.dispose;
        result.value.dispose = () => {
          childrenWhenDisposed.push(result.value.root.children.length);
          dispose();
        };
      }
      return result;
    };
    const result = await applyMeshEdits('id-1', { ...base.deps, loadModelAsset: watching });
    expect(result.ok).toBe(true);
    expect(childrenWhenDisposed[0]).toBeGreaterThan(0);
  });

  it('R25 hiding every part is refused', async () => {
    const base = await openProject();
    base.session.hide([1, 2]);
    expect(await applyMeshEdits('id-1', base.deps)).toMatchObject({ ok: false, error: { code: 'all-hidden' } });
    expect(await base.fixture.blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R25 an unknown project is a store failure', async () => {
    const base = await openProject();
    base.session.hide([1]);
    expect(await applyMeshEdits('nope', base.deps)).toMatchObject({ ok: false, error: { code: 'store-failed' } });
  });
});

describe('R26 Restore original', () => {
  it('R26 points the project at the original again, forgets it and removes the edited file', async () => {
    const { fixture, session, deps } = await openProject();
    session.hide([1]);
    await applyMeshEdits('id-1', deps);
    const restored = await restoreOriginalModel('id-1', { store: fixture.store, engine: { loadModel } });
    if (!restored.ok) throw new Error(restored.error.message);
    expect(restored.value.modelBlobKey).toBe('model.glb');
    expect(restored.value.originalModelBlobKey).toBeUndefined();
    expect(restored.value.mesh.triangleCount).toBe(24);
    expect(await fixture.blobs.list('id-1')).toEqual(['model.glb']);
  });

  it('R26 a project that was never edited has nothing to restore', async () => {
    const { fixture } = await openProject();
    expect(await restoreOriginalModel('id-1', { store: fixture.store, engine: { loadModel } })).toMatchObject({ ok: false, error: { code: 'no-original' } });
  });

  it('R26 an original file that is missing changes nothing', async () => {
    const { fixture, session, deps } = await openProject();
    session.hide([1]);
    await applyMeshEdits('id-1', deps);
    await fixture.store.deleteBlob('id-1', 'model.glb');
    const result = await restoreOriginalModel('id-1', { store: fixture.store, engine: { loadModel } });
    expect(result).toMatchObject({ ok: false, error: { code: 'store-failed' } });
    const after = await fixture.store.loadProject('id-1');
    expect(after.ok && after.value).toMatchObject({ modelBlobKey: 'model-edit-e1.glb', originalModelBlobKey: 'model.glb' });
  });
});

import { BoxGeometry, Mesh, MeshStandardMaterial, Scene } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { applyMeshEdits } from '../../../src/meshEdit/apply/applyMeshEdits';
import { startPreparingApply } from '../../../src/meshEdit/apply/preparedApply';
import { createEditSession } from '../../../src/meshEdit/view/editCommands';
import { loadModel } from '../../../src/projection/engine';
import { exportSceneGlb } from '../../../src/viewport/exportSceneGlb';
import { loadModelAsset } from '../../../src/viewport/loadModelAsset';
import { createTestStore, sampleNewProject } from '../../projects/store/storeFixtures';
import { installNodeFileReader } from '../../support/installNodeFileReader';

beforeAll(installNodeFileReader);

async function twoBoxGlb(): Promise<ArrayBuffer> {
  const scene = new Scene();
  const far = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
  far.position.x = 10;
  scene.add(new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial()), far);
  return (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer;
}

async function openProject() {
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
  return { fixture, session: opened.value };
}

// loadModelAsset that remembers the assets it made
function recordingLoader() {
  const assets: { dispose: ReturnType<typeof vi.fn> }[] = [];
  const load = vi.fn(async (...args: Parameters<typeof loadModelAsset>) => {
    const result = await loadModelAsset(...args);
    if (result.ok) {
      result.value.dispose = vi.fn(result.value.dispose);
      assets.push(result.value as unknown as { dispose: ReturnType<typeof vi.fn> });
    }
    return result;
  });
  return { load, assets };
}

describe('startPreparingApply (mesh edit R25: what Apply needs is read while the mode is open, not when Esc is pressed)', () => {
  it('mesh edit R25 reads the project, the stored file and a copy of the model with every triangle once', async () => {
    const { fixture } = await openProject();
    const loader = recordingLoader();
    const read = vi.spyOn(fixture.store, 'readBlob');

    const prepared = await startPreparingApply('id-1', { store: fixture.store, loadModelAsset: loader.load }).take();

    expect(prepared?.project.modelBlobKey).toBe('model.glb');
    expect(prepared?.sourceBytes.byteLength).toBeGreaterThan(0);
    expect(prepared?.scratch.meshes).toHaveLength(2);
    expect(loader.load).toHaveBeenCalledTimes(1);
    expect(loader.load.mock.calls[0]![1]).toEqual({ includeHidden: true });
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('mesh edit R25 what was prepared can be taken once; asking again gives nothing, so a second Apply reads for itself', async () => {
    const { fixture } = await openProject();
    const preparation = startPreparingApply('id-1', { store: fixture.store, loadModelAsset });
    expect(await preparation.take()).not.toBeNull();
    expect(await preparation.take()).toBeNull();
  });

  it('mesh edit R25 discarding unused work frees the copy of the model, also when it is still being read', async () => {
    const { fixture } = await openProject();
    const loader = recordingLoader();
    const preparation = startPreparingApply('id-1', { store: fixture.store, loadModelAsset: loader.load });
    preparation.discard(); // before the read is done
    await vi.waitFor(() => expect(loader.assets).toHaveLength(1));
    await vi.waitFor(() => expect(loader.assets[0]!.dispose).toHaveBeenCalled());
    expect(await preparation.take()).toBeNull(); // nothing is left to take after a discard
  });

  it('mesh edit R25 discarding after it is ready frees the copy and a later take gives nothing', async () => {
    const { fixture } = await openProject();
    const loader = recordingLoader();
    const preparation = startPreparingApply('id-1', { store: fixture.store, loadModelAsset: loader.load });
    await vi.waitFor(() => expect(loader.assets).toHaveLength(1));
    await Promise.resolve(); // let the preparation settle
    preparation.discard();
    await vi.waitFor(() => expect(loader.assets[0]!.dispose).toHaveBeenCalled());
    expect(await preparation.take()).toBeNull();
  });

  it('mesh edit R25 a project that cannot be read gives nothing to take (Apply then reads for itself and reports the problem)', async () => {
    const { fixture } = await openProject();
    expect(await startPreparingApply('no-such-project', { store: fixture.store, loadModelAsset }).take()).toBeNull();
  });

  it('mesh edit R25 a stored file that cannot be parsed gives nothing to take', async () => {
    const { fixture } = await openProject();
    const broken = vi.fn(async () => ({ ok: false as const, error: { code: 'parse-failed' as const, message: 'bad' } }));
    expect(await startPreparingApply('id-1', { store: fixture.store, loadModelAsset: broken }).take()).toBeNull();
  });
});

describe('applyMeshEdits with a preparation (mesh edit R25)', () => {
  it('mesh edit R25 uses what was prepared: the stored file is not read and the model is not parsed again, and the result is the same', async () => {
    const { fixture, session } = await openProject();
    session.hide([1]);
    const prepared = await startPreparingApply('id-1', { store: fixture.store, loadModelAsset }).take();
    const loader = recordingLoader();
    const read = vi.spyOn(fixture.store, 'readBlob');
    const load = vi.spyOn(fixture.store, 'loadProject');
    let counter = 0;

    const result = await applyMeshEdits('id-1', { store: fixture.store, loadModelAsset: loader.load, exportScene: exportSceneGlb, session, newId: () => `e${++counter}` }, prepared);

    if (!result.ok) throw new Error(result.error.message);
    expect(result.value.project).toMatchObject({ modelBlobKey: 'model-edit-e1.glb', originalModelBlobKey: 'model.glb' });
    expect(result.value.project.mesh.triangleCount).toBe(12);
    expect(loader.load).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(load).toHaveBeenCalledTimes(1); // only the read of the record after it was changed
  });

  it('mesh edit R25 without a preparation it reads for itself as before', async () => {
    const { fixture, session } = await openProject();
    session.hide([1]);
    const loader = recordingLoader();
    const result = await applyMeshEdits('id-1', { store: fixture.store, loadModelAsset: loader.load, exportScene: exportSceneGlb, session, newId: () => 'e1' }, null);
    expect(result.ok).toBe(true);
    expect(loader.load).toHaveBeenCalledTimes(1);
  });
});

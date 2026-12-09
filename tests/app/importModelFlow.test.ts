import { describe, expect, it, vi } from 'vitest';
import { importModelFlow, type ImportModelDeps } from '../../src/app/importModelFlow';
import { loadModel } from '../../src/projection/engine';
import { loadModelAsset, type ModelAsset } from '../../src/viewport/loadModelAsset';
import type { NewProjectInput } from '../../src/projects/ProjectStore';
import { storeFailure } from '../../src/projects/storeError';
import { sampleProjectRecord } from '../projects/projectFixtures';
import { buildGlb } from '../support/buildGlb';

const QUAD = { name: 'Quad', positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], indices: [0, 1, 2, 0, 2, 3], uvs: [0, 0, 1, 0, 1, 1, 0, 1] };

function fileOf(name: string, bytes: ArrayBuffer) {
  return { name, arrayBuffer: async () => bytes };
}

function fakeStore() {
  const created: NewProjectInput[] = [];
  const createProject = vi.fn(async (input: NewProjectInput) => {
    created.push(input);
    return { ok: true as const, value: sampleProjectRecord({ name: input.name }) };
  });
  return { store: { createProject }, created, createProject };
}

function depsWith(store: ImportModelDeps['store'], overrides: Partial<ImportModelDeps> = {}): ImportModelDeps {
  return { store, loadModel, loadModelAsset, ...overrides };
}

describe('importModelFlow', () => {
  it('projects R9 the project is named after the file and stores the model bytes, mesh record and default generate settings', async () => {
    const { store, created } = fakeStore();
    const glb = buildGlb([QUAD]);
    const result = await importModelFlow(fileOf('Orc helmet.glb', glb), depsWith(store));
    expect(result.ok).toBe(true);
    expect(created).toHaveLength(1);
    const input = created[0]!;
    expect(input.name).toBe('Orc helmet');
    expect(input.model.size).toBe(glb.byteLength);
    expect(input.mesh).toMatchObject({ vertexCount: 4, triangleCount: 2, uvSource: 'file' });
    expect(input.generate).toEqual({ prompt: '', referenceImages: [], channel: 'albedo', normalDetail: 2, provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', atlasKey: '2K', atlasRender: 'grey', tileBorder: true, quality: 'medium', mode: 'standard', customPlan: null, customSetups: [] });
    expect(input).not.toHaveProperty('textures');
  });

  it('projects R9 a name the person typed is the project name, whatever the file is called', async () => {
    const { store, created } = fakeStore();
    await importModelFlow(fileOf('Orc helmet.glb', buildGlb([QUAD])), depsWith(store, { name: 'My orc' }));
    expect(created[0]!.name).toBe('My orc');
  });

  it('projects R9 a file with no usable name becomes Untitled', async () => {
    const { store, created } = fakeStore();
    await importModelFlow(fileOf('.glb', buildGlb([QUAD])), depsWith(store));
    expect(created[0]!.name).toBe('Untitled');
  });

  it('projects R9 a model without UVs is stored with uvSource none', async () => {
    const { store, created } = fakeStore();
    await importModelFlow(fileOf('bare.glb', buildGlb([{ name: 'Bare', positions: QUAD.positions, indices: QUAD.indices }])), depsWith(store));
    expect(created[0]!.mesh.uvSource).toBe('none');
  });

  it('textures R17 the model\'s own textures stay inside the stored file: none are copied into the project, and the loaded model is freed', async () => {
    const { store, created } = fakeStore();
    const png = new Blob(['x'], { type: 'image/png' });
    const bytes = vi.fn(async () => png);
    const fakeAsset: ModelAsset = {
      root: {} as ModelAsset['root'],
      meshes: [],
      materials: [],
      sourceMaterials: [],
      bounds: { center: {} as never, radius: 1 },
      dispose: vi.fn(),
      textures: [{ materialName: 'Body', materialIndex: 0, channel: 'albedo', width: 8, height: 8, colorSpace: 'srgb', bytes, thumbnail: async () => png }],
    };
    const result = await importModelFlow(fileOf('t.glb', buildGlb([QUAD])), depsWith(store, { loadModelAsset: async () => ({ ok: true, value: fakeAsset }) }));
    expect(result.ok).toBe(true);
    expect(created[0]).not.toHaveProperty('textures');
    expect(bytes).not.toHaveBeenCalled();
    expect(fakeAsset.dispose).toHaveBeenCalled();
  });

  it('projects R9 a store that throws returns a store-failed error', async () => {
    const createProject = vi.fn(async (): Promise<never> => {
      throw new Error('database closed');
    });
    const result = await importModelFlow(fileOf('x.glb', buildGlb([QUAD])), depsWith({ createProject }));
    expect(result).toMatchObject({ ok: false, error: { code: 'store-failed' } });
  });

  it('projects R9 when the viewport loader fails the engine geometry that was already loaded is freed', async () => {
    const { store } = fakeStore();
    const disposeGeometry = vi.fn();
    const trackingLoadModel: ImportModelDeps['loadModel'] = async (glb) => {
      const loaded = await loadModel(glb);
      if (loaded.ok) loaded.value.geometry.dispose = disposeGeometry;
      return loaded;
    };
    const failingAssetLoader: ImportModelDeps['loadModelAsset'] = async () => ({ ok: false, error: { code: 'parse-failed', message: 'No.' } });
    const result = await importModelFlow(fileOf('x.glb', buildGlb([QUAD])), depsWith(store, { loadModel: trackingLoadModel, loadModelAsset: failingAssetLoader }));
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-model' } });
    expect(disposeGeometry).toHaveBeenCalled();
  });

  it('projects R9 success returns the new project record for the caller to open', async () => {
    const { store } = fakeStore();
    const result = await importModelFlow(fileOf('x.glb', buildGlb([QUAD])), depsWith(store));
    expect(result).toMatchObject({ ok: true, value: { name: 'x' } });
  });

  it('projects R9 a file that is not a GLB returns an error and stores nothing', async () => {
    const { store, createProject } = fakeStore();
    const result = await importModelFlow(fileOf('notes.glb', new TextEncoder().encode('hello world').buffer as ArrayBuffer), depsWith(store));
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-model' } });
    expect(createProject).not.toHaveBeenCalled();
  });

  it('projects R9 a GLB with no mesh returns an error and stores nothing', async () => {
    const { store, createProject } = fakeStore();
    const result = await importModelFlow(fileOf('empty.glb', buildGlb([])), depsWith(store));
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid-model' } });
    expect(createProject).not.toHaveBeenCalled();
  });

  it('projects R9 an unreadable file returns an error and stores nothing', async () => {
    const { store, createProject } = fakeStore();
    const broken = { name: 'a.glb', arrayBuffer: async (): Promise<ArrayBuffer> => { throw new Error('disk gone'); } };
    const result = await importModelFlow(broken, depsWith(store));
    expect(result).toMatchObject({ ok: false, error: { code: 'unreadable' } });
    expect(createProject).not.toHaveBeenCalled();
  });

  it('projects R9 a store failure comes back as a store-failed error with the store message', async () => {
    const createProject = vi.fn(async () => storeFailure('quota-exceeded', 'The browser is out of space.'));
    const result = await importModelFlow(fileOf('big.glb', buildGlb([QUAD])), depsWith({ createProject }));
    expect(result).toEqual({ ok: false, error: { code: 'store-failed', message: 'The browser is out of space.' } });
  });

  it('projects R9 the loaders each get their own copy of the bytes', async () => {
    const { store } = fakeStore();
    const seen: ArrayBuffer[] = [];
    const spy = <T>(real: (glb: ArrayBuffer) => Promise<T>) => async (glb: ArrayBuffer) => {
      seen.push(glb);
      return real(glb);
    };
    await importModelFlow(fileOf('s.glb', buildGlb([QUAD])), depsWith(store, { loadModel: spy(loadModel), loadModelAsset: spy(loadModelAsset) }));
    expect(seen).toHaveLength(2);
    expect(seen[0]).not.toBe(seen[1]);
  });
});

describe('importModelFlow texture size (projects R18)', () => {
  it('projects R18 asks for the size after the model is read and stores the answer', async () => {
    const { store, created, createProject } = fakeStore();
    const chooseTextureSize = vi.fn(async () => {
      expect(createProject).not.toHaveBeenCalled();
      return 4096 as const;
    });
    await importModelFlow(fileOf('a.glb', buildGlb([QUAD])), depsWith(store, { chooseTextureSize }));
    expect(created[0]!.textureSizePx).toBe(4096);
  });

  it('projects R18 no answer creates nothing', async () => {
    const { store, createProject } = fakeStore();
    const result = await importModelFlow(fileOf('a.glb', buildGlb([QUAD])), depsWith(store, { chooseTextureSize: async () => null }));
    expect(result).toMatchObject({ ok: false, error: { code: 'cancelled' } });
    expect(createProject).not.toHaveBeenCalled();
  });

  it('projects R18 a file that is not a model never asks', async () => {
    const { store } = fakeStore();
    const chooseTextureSize = vi.fn(async () => 2048 as const);
    await importModelFlow(fileOf('bad.glb', new ArrayBuffer(8)), depsWith(store, { chooseTextureSize }));
    expect(chooseTextureSize).not.toHaveBeenCalled();
  });
});

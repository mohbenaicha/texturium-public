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
    expect(input.generate).toEqual({ prompt: '', referenceImages: [], channel: 'albedo', provider: 'gemini', modelId: 'gemini-3-pro-image', resolutionKey: '2K', quality: 'medium' });
    expect(input.textures).toEqual([]);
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

  it('projects R9 textures from the viewport are stored with their colour space as srgb or linear', async () => {
    const { store, created } = fakeStore();
    const png = (label: string) => new Blob([label], { type: 'image/png' });
    const fakeAsset: ModelAsset = {
      root: {} as ModelAsset['root'],
      bounds: { center: {} as never, radius: 1 },
      dispose: vi.fn(),
      textures: [
        { materialName: 'Body', channel: 'albedo', width: 512, height: 256, colorSpace: 'srgb', bytes: async () => png('a') },
        { materialName: 'Body', channel: 'normal', width: 512, height: 256, colorSpace: 'srgb-linear', bytes: async () => png('n') },
        { materialName: 'Body', channel: 'rough', width: 64, height: 64, colorSpace: '', bytes: async () => png('r') },
      ],
    };
    const result = await importModelFlow(fileOf('t.glb', buildGlb([QUAD])), depsWith(store, { loadModelAsset: async () => ({ ok: true, value: fakeAsset }) }));
    expect(result.ok).toBe(true);
    expect(created[0]!.textures.map(({ materialName, channel, width, height, colorSpace }) => ({ materialName, channel, width, height, colorSpace }))).toEqual([
      { materialName: 'Body', channel: 'albedo', width: 512, height: 256, colorSpace: 'srgb' },
      { materialName: 'Body', channel: 'normal', width: 512, height: 256, colorSpace: 'linear' },
      { materialName: 'Body', channel: 'rough', width: 64, height: 64, colorSpace: 'linear' },
    ]);
    expect(await created[0]!.textures[0]!.blob.text()).toBe('a');
    expect(fakeAsset.dispose).toHaveBeenCalled();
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

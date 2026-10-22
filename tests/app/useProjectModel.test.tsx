// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectModel, type ModelViewport } from '../../src/app/useProjectModel';
import { storeFailure } from '../../src/projects/storeError';
import { sampleProjectRecord } from '../projects/projectFixtures';
import { storeWithFullProject } from '../projects/zip/zipFixtures';

afterEach(cleanup);

function fakeViewport(result: Awaited<ReturnType<ModelViewport['loadModelAsset']>> = { ok: true, value: { textures: [] } as never }) {
  const loadModelAsset = vi.fn<ModelViewport['loadModelAsset']>(async () => result);
  return { viewport: { loadModelAsset } satisfies ModelViewport, loadModelAsset };
}

function fakeStore(overrides: Partial<{ loadProject: unknown; readBlob: unknown }> = {}) {
  const record = sampleProjectRecord();
  const loadProject = vi.fn(async () => ({ ok: true as const, value: record }));
  const readBlob = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]));
  return { store: { loadProject, readBlob, ...overrides } as never, record, loadProject, readBlob };
}

describe('useProjectModel', () => {
  it('projects R9 once the viewport is ready the stored model bytes go to it and the project record is returned', async () => {
    const { store, record, readBlob } = fakeStore();
    const { viewport, loadModelAsset } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, record.id, viewport));
    await waitFor(() => expect(result.current.project).toEqual(record));
    expect(readBlob).toHaveBeenCalledWith(record.id, record.modelBlobKey);
    expect(loadModelAsset).toHaveBeenCalledTimes(1);
    expect(new Uint8Array(loadModelAsset.mock.calls[0]![0])).toEqual(new Uint8Array([1, 2, 3]));
    expect(result.current.error).toBeNull();
  });

  it('projects R10 opening a project from the real store reads its model file and no other file', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    const get = vi.spyOn(blobs, 'get');
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, projectId, viewport));
    await waitFor(() => expect(result.current.project).not.toBeNull());
    expect(get.mock.calls).toEqual([[projectId, 'model.glb']]);
  });

  it('projects R10 a baked texture is listed from the record and its file is read only when that texture is asked for', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    const get = vi.spyOn(blobs, 'get');
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, projectId, viewport));
    await waitFor(() => expect(result.current.textures).toHaveLength(1));
    expect(get.mock.calls.map(([, key]) => key)).toEqual(['model.glb']); // the visible texture is listed, not read
    const baked = result.current.textures![0]!;
    expect(baked.materialName).toBe('Baked texture');
    await baked.bytes();
    const bakedKey = result.current.project!.textures.find((texture) => texture.source === 'baked')!.blobKey;
    expect(get.mock.calls.map(([, key]) => key)).toEqual(['model.glb', bakedKey]);
  });

  it('projects R9 nothing is read until the viewport exists', async () => {
    const { store, loadProject } = fakeStore();
    const { result } = renderHook(() => useProjectModel(store, 'p1', null));
    await Promise.resolve();
    expect(loadProject).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ project: null, error: null, textures: null });
  });

  it('mode R32 the project\'s baked textures follow the model\'s own in the textures list', async () => {
    const own = [{ materialName: 'Skin', materialIndex: 0, channel: 'albedo', width: 4, height: 4, colorSpace: 'srgb', bytes: async () => new Blob() }];
    const { store, record } = fakeStore({
      loadProject: vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), textures: [{ materialName: '', channel: 'albedo', blobKey: 'sets/a/bake-1.png', width: 512, height: 512, colorSpace: 'srgb', source: 'baked', setId: 'a' }] } })),
    });
    const { viewport } = fakeViewport({ ok: true, value: { textures: own } as never });
    const { result } = renderHook(() => useProjectModel(store, record.id, viewport));
    await waitFor(() => expect(result.current.textures).toHaveLength(2));
    expect(result.current.textures?.map((texture) => texture.materialName)).toEqual(['Skin', 'Baked texture']);
  });

  it('mode R32 reload reads the project again, so a new bake or a swapped model shows', async () => {
    let calls = 0;
    const loadProject = vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), name: `v${++calls}` } }));
    const { store } = fakeStore({ loadProject });
    const { viewport, loadModelAsset } = fakeViewport({ ok: true, value: { textures: [] } as never });
    const { result } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(result.current.project?.name).toBe('v1'));
    let reloaded: Promise<string | null> = Promise.resolve('not asked');
    act(() => void (reloaded = result.current.reload()));
    await act(async () => expect(await reloaded).toBeNull()); // settles only once the model is shown
    expect(result.current.project?.name).toBe('v2');
    expect(loadModelAsset).toHaveBeenCalledTimes(2);
  });

  it('generate R17 reload gives the message when the viewport cannot show the model again', async () => {
    const { store } = fakeStore();
    const shown = vi.fn<ModelViewport['loadModelAsset']>(async () => ({ ok: true, value: { textures: [] } as never }));
    const viewport: ModelViewport = { loadModelAsset: shown };
    const { result } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(result.current.project).not.toBeNull());
    shown.mockResolvedValueOnce({ ok: false, error: { code: 'parse-failed', message: 'This model could not be read.' } });
    let reloaded: Promise<string | null> = Promise.resolve('not asked');
    act(() => void (reloaded = result.current.reload()));
    expect(await reloaded).toBe('This model could not be read.');
  });

  it('generate R17 a reload still waiting when the view is left settles with a message', async () => {
    const { store } = fakeStore();
    const { viewport } = fakeViewport();
    const { result, unmount } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(result.current.project).not.toBeNull());
    let settled: string | null | undefined;
    act(() => void result.current.reload().then((problem) => (settled = problem)));
    unmount();
    await waitFor(() => expect(settled).toBe('The project was closed.'));
  });

  it('viewport-layout R6 the textures of the shown model are returned, and are null after a failure', async () => {
    const textures = [{ materialName: 'Skin', materialIndex: 0, channel: 'albedo', width: 4, height: 4, colorSpace: 'srgb', bytes: async () => new Blob() }];
    const { store, record } = fakeStore();
    const shown = fakeViewport({ ok: true, value: { textures } as never });
    const { result } = renderHook(() => useProjectModel(store, record.id, shown.viewport));
    await waitFor(() => expect(result.current.textures).toHaveLength(2)); // the model's own, then the fixture project's one bake
    expect(result.current.textures?.[0]).toBe(textures[0]);

    const failed = fakeViewport({ ok: false, error: { code: 'parse-failed', message: 'This model could not be read.' } });
    const { result: failure } = renderHook(() => useProjectModel(store, record.id, failed.viewport));
    await waitFor(() => expect(failure.current.error).not.toBeNull());
    expect(failure.current.textures).toBeNull();
  });

  it('projects R9 a project that cannot be loaded gives its message and loads no model', async () => {
    const { store } = fakeStore({ loadProject: vi.fn(async () => storeFailure('corrupt', 'This project is damaged.')) });
    const { viewport, loadModelAsset } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(result.current.error).toBe('This project is damaged.'));
    expect(loadModelAsset).not.toHaveBeenCalled();
  });

  it('projects R9 a missing model file gives a plain message', async () => {
    const { store } = fakeStore({ readBlob: vi.fn(async () => null) });
    const { viewport, loadModelAsset } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(result.current.error).toBe('The model file for this project is missing.'));
    expect(loadModelAsset).not.toHaveBeenCalled();
  });

  it('projects R9 a model the viewport cannot read gives the viewport message but keeps the project', async () => {
    const { store, record } = fakeStore();
    const { viewport } = fakeViewport({ ok: false, error: { code: 'parse-failed', message: 'This model could not be read.' } });
    const { result } = renderHook(() => useProjectModel(store, record.id, viewport));
    await waitFor(() => expect(result.current.error).toBe('This model could not be read.'));
    expect(result.current.project).toEqual(record);
  });

  it('projects R9 leaving while the model file is being read does not touch the viewport', async () => {
    let release: (bytes: ArrayBuffer) => void = () => undefined;
    const arrayBuffer = vi.fn(() => new Promise<ArrayBuffer>((resolve) => (release = resolve)));
    const slowBlob = { arrayBuffer } as unknown as Blob;
    const { store } = fakeStore({ readBlob: vi.fn(async () => slowBlob) });
    const { viewport, loadModelAsset } = fakeViewport();
    const { unmount } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(arrayBuffer).toHaveBeenCalled());
    unmount();
    release(new ArrayBuffer(3));
    await Promise.resolve();
    await Promise.resolve();
    expect(loadModelAsset).not.toHaveBeenCalled();
  });

  it('projects R9 leaving before the load finishes does not touch the viewport', async () => {
    let release: (blob: Blob) => void = () => undefined;
    const readBlob = vi.fn(() => new Promise<Blob | null>((resolve) => (release = resolve)));
    const { store } = fakeStore({ readBlob });
    const { viewport, loadModelAsset } = fakeViewport();
    const { unmount } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(readBlob).toHaveBeenCalled());
    unmount();
    release(new Blob([new Uint8Array(1)]));
    await Promise.resolve();
    await Promise.resolve();
    expect(loadModelAsset).not.toHaveBeenCalled();
  });
});

// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectModel, type ModelViewport } from '../../src/app/useProjectModel';
import type { PictureRecord } from '../../src/projects/records/pictureRecords';
import { storeFailure } from '../../src/projects/storeError';
import { sampleProjectRecord } from '../projects/projectFixtures';
import { storeWithFullProject } from '../projects/zip/zipFixtures';

afterEach(cleanup);

function fakeViewport(result: Awaited<ReturnType<ModelViewport['loadModelAsset']>> = { ok: true, value: { textures: [], materials: [] } as never }) {
  const loadModelAsset = vi.fn<ModelViewport['loadModelAsset']>(async () => result);
  return { viewport: { loadModelAsset } satisfies ModelViewport, loadModelAsset };
}

function fakeStore(overrides: Partial<{ loadProject: unknown; readBlob: unknown }> = {}) {
  const record = sampleProjectRecord();
  const loadProject = vi.fn(async () => ({ ok: true as const, value: record }));
  const readBlob = vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]));
  return { store: { loadProject, readBlob, ...overrides } as never, record, loadProject, readBlob };
}

const pictureRecord = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 8, height: 8, createdAt: '2026-10-18T10:00:00.000Z', origin: { kind: 'bake', setId: 'a' } });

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

  it('textures R20 opening a project from the real store reads its model file and no picture file', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    const get = vi.spyOn(blobs, 'get');
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, projectId, viewport));
    await waitFor(() => expect(result.current.project).not.toBeNull());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(get.mock.calls).toEqual([[projectId, 'model.glb']]);
  });

  it('viewport-layout R31 loading is true from the start until the model is shown, true again during a reload, and false after a failure', async () => {
    const { store } = fakeStore();
    const { viewport } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, 'p1', viewport));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    let reloaded: Promise<string | null> = Promise.resolve('not asked');
    act(() => void (reloaded = result.current.reload()));
    expect(result.current.loading).toBe(true);
    await act(async () => void (await reloaded));
    expect(result.current.loading).toBe(false);
    const failing = fakeStore({ loadProject: vi.fn(async () => storeFailure('corrupt', 'Gone.')) });
    const failed = renderHook(() => useProjectModel(failing.store, 'p1', viewport));
    await waitFor(() => expect(failed.result.current.loading).toBe(false));
    expect(failed.result.current.error).toBe('Gone.');
  });

  it('projects R9 nothing is read until the viewport exists', async () => {
    const { store, loadProject } = fakeStore();
    const { result } = renderHook(() => useProjectModel(store, 'p1', null));
    await Promise.resolve();
    expect(loadProject).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ project: null, error: null, textures: null, materials: null });
  });

  it('textures R13 reload reads the project again, so a swapped model shows, and every shown model gets its own key', async () => {
    let calls = 0;
    const loadProject = vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), name: `v${++calls}` } }));
    const { store } = fakeStore({ loadProject });
    const { viewport, loadModelAsset } = fakeViewport();
    const { result } = renderHook(() => useProjectModel(store, 'p1', viewport));
    await waitFor(() => expect(result.current.project?.name).toBe('v1'));
    const firstKey = result.current.modelKey;
    let reloaded: Promise<string | null> = Promise.resolve('not asked');
    act(() => void (reloaded = result.current.reload()));
    await act(async () => expect(await reloaded).toBeNull()); // settles only once the model is shown
    expect(result.current.project?.name).toBe('v2');
    expect(loadModelAsset).toHaveBeenCalledTimes(2);
    expect(result.current.modelKey).toBeGreaterThan(firstKey);
  });

  it('mesh edit R25 adoptProject takes a new project record without reading the model again: no loading, same key, same textures and materials', async () => {
    const { store, record } = fakeStore();
    const textures = [{ materialName: 'Skin', materialIndex: 0, channel: 'albedo', width: 4, height: 4, colorSpace: 'srgb', bytes: async () => new Blob() }];
    const materials = [{ index: 0, name: 'Skin' }];
    const { viewport, loadModelAsset } = fakeViewport({ ok: true, value: { textures, materials } as never });
    const { result } = renderHook(() => useProjectModel(store, record.id, viewport));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const before = result.current;

    act(() => result.current.adoptProject({ ...record, modelBlobKey: 'model-edit-1.glb' }));

    expect(result.current.project?.modelBlobKey).toBe('model-edit-1.glb');
    expect(result.current.loading).toBe(false);
    expect(result.current.modelKey).toBe(before.modelKey);
    expect(result.current.textures).toBe(before.textures);
    expect(result.current.materials).toBe(before.materials);
    expect(loadModelAsset).toHaveBeenCalledTimes(1);
  });

  it('generate R17 reload gives the message when the viewport cannot show the model again', async () => {
    const { store } = fakeStore();
    const shown = vi.fn<ModelViewport['loadModelAsset']>(async () => ({ ok: true, value: { textures: [], materials: [] } as never }));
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

  it('viewport-layout R6 the model\'s own textures and its materials are returned, and are null after a failure', async () => {
    const textures = [{ materialName: 'Skin', materialIndex: 0, channel: 'albedo', width: 4, height: 4, colorSpace: 'srgb', bytes: async () => new Blob() }];
    const materials = [{ index: 0, name: 'Skin' }];
    const { store, record } = fakeStore();
    const shown = fakeViewport({ ok: true, value: { textures, materials } as never });
    const { result } = renderHook(() => useProjectModel(store, record.id, shown.viewport));
    await waitFor(() => expect(result.current.textures).toEqual(textures)); // the model's own pictures only: generated ones are the project's
    expect(result.current.textures?.[0]).toBe(textures[0]);
    expect(result.current.materials).toEqual(materials);

    const failed = fakeViewport({ ok: false, error: { code: 'parse-failed', message: 'This model could not be read.' } });
    const { result: failure } = renderHook(() => useProjectModel(store, record.id, failed.viewport));
    await waitFor(() => expect(failure.current.error).not.toBeNull());
    expect(failure.current.textures).toBeNull();
    expect(failure.current.materials).toBeNull();
  });

  describe('refreshProject (textures R12, R14)', () => {
    it('textures R12 re-reads the record and replaces only the pictures, slots and set ids; the model is not loaded again', async () => {
      const first = { ...sampleProjectRecord(), name: 'Typed name', pictures: [], slots: [], setIds: [] };
      const stored = { ...first, name: 'Older name', pictures: [pictureRecord('p1')], slots: [{ materialIndex: 0, materialName: 'Body', channel: 'albedo' as const, pictureId: 'p1' }], setIds: ['s1'] };
      const loadProject = vi.fn()
        .mockResolvedValueOnce({ ok: true as const, value: first })
        .mockResolvedValue({ ok: true as const, value: stored });
      const { store } = fakeStore({ loadProject });
      const { viewport, loadModelAsset } = fakeViewport();
      const { result } = renderHook(() => useProjectModel(store, first.id, viewport));
      await waitFor(() => expect(result.current.project?.name).toBe('Typed name'));
      await act(async () => void (await result.current.refreshProject()));
      expect(result.current.project).toMatchObject({ name: 'Typed name', pictures: stored.pictures, slots: stored.slots, setIds: ['s1'] });
      expect(loadModelAsset).toHaveBeenCalledTimes(1);
      expect(result.current.loading).toBe(false);
    });

    it('normal-reauthor R19 re-reads the recipes too: a recipe stored since (a new generation, a first save) is known, and one removed is gone', async () => {
      const recipe = { pictureId: 'n1', baseBlobKey: 'normals/b1.png', params: { slopeDeg: 45, seamRadius: 4, seamFlatten: 100 }, createdAt: '2026-11-24T10:00:00.000Z' };
      const first = { ...sampleProjectRecord(), pictures: [], slots: [], setIds: [] };
      const withRecipe = { ...first, normalRecipes: [recipe] };
      const loadProject = vi.fn().mockResolvedValueOnce({ ok: true as const, value: first }).mockResolvedValueOnce({ ok: true as const, value: withRecipe }).mockResolvedValue({ ok: true as const, value: first });
      const { store } = fakeStore({ loadProject });
      const { viewport } = fakeViewport();
      const { result } = renderHook(() => useProjectModel(store, first.id, viewport));
      await waitFor(() => expect(result.current.project).not.toBeNull());
      await act(async () => void (await result.current.refreshProject()));
      expect(result.current.project?.normalRecipes).toEqual([recipe]);
      await act(async () => void (await result.current.refreshProject()));
      expect(result.current.project?.normalRecipes).toBeUndefined();
    });

    it('textures R12 a record that cannot be read leaves the project as it was', async () => {
      const record = sampleProjectRecord();
      const loadProject = vi.fn().mockResolvedValueOnce({ ok: true as const, value: record }).mockResolvedValue(storeFailure('corrupt', 'Gone.'));
      const { store } = fakeStore({ loadProject });
      const { viewport } = fakeViewport();
      const { result } = renderHook(() => useProjectModel(store, record.id, viewport));
      await waitFor(() => expect(result.current.project).toEqual(record));
      await act(async () => void (await result.current.refreshProject()));
      expect(result.current.project).toEqual(record);
      expect(result.current.error).toBeNull();
    });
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

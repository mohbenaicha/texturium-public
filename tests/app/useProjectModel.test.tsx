// @vitest-environment jsdom
import { cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectModel, type ModelViewport } from '../../src/app/useProjectModel';
import { storeFailure } from '../../src/projects/storeError';
import { sampleProjectRecord } from '../projects/projectFixtures';
import { storeWithFullProject } from '../projects/zip/zipFixtures';

afterEach(cleanup);

function fakeViewport(result: Awaited<ReturnType<ModelViewport['loadModelAsset']>> = { ok: true, value: {} as never }) {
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

  it('projects R9 nothing is read until the viewport exists', async () => {
    const { store, loadProject } = fakeStore();
    const { result } = renderHook(() => useProjectModel(store, 'p1', null));
    await Promise.resolve();
    expect(loadProject).not.toHaveBeenCalled();
    expect(result.current).toEqual({ project: null, error: null, textures: null });
  });

  it('viewport-layout R6 the textures of the shown model are returned, and are null after a failure', async () => {
    const textures = [{ materialName: 'Skin', materialIndex: 0, channel: 'albedo', width: 4, height: 4, colorSpace: 'srgb', bytes: async () => new Blob() }];
    const { store, record } = fakeStore();
    const shown = fakeViewport({ ok: true, value: { textures } as never });
    const { result } = renderHook(() => useProjectModel(store, record.id, shown.viewport));
    await waitFor(() => expect(result.current.textures).toEqual(textures));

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

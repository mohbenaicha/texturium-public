// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useEngineModel, type EngineModelOptions } from '../../../src/app/host/useEngineModel';
import type { LoadedModel } from '../../../src/projection/engine';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const fakeModel = (): LoadedModel => ({ geometry: { dispose: vi.fn() } as never, meshRecord: {} as never, bounds: {} as never });
const blob = () => new Blob([new Uint8Array([1, 2, 3])]);
const loading = (value: LoadedModel) => vi.fn<EngineModelOptions['loadModel']>(async () => ({ ok: true, value }));
// The hook's inputs are stable in the app (the store and the engine function), so each test builds them once.
const storeWith = (readBlob: EngineModelOptions['store']['readBlob']): EngineModelOptions['store'] => ({ readBlob });

describe('useEngineModel (mode R31, generate R18)', () => {
  it('R31 there is no model until a project is given, and nothing is read', async () => {
    const readBlob = vi.fn(async () => blob());
    const options = { store: storeWith(readBlob), project: null, loadModel: loading(fakeModel()) };
    const { result } = renderHook(() => useEngineModel(options));
    await Promise.resolve();
    expect(result.current.model).toBeNull();
    expect(readBlob).not.toHaveBeenCalled();
  });

  it('R31 the stored model file is read and loaded for the engine', async () => {
    const project = sampleProjectRecord();
    const model = fakeModel();
    const readBlob = vi.fn(async () => blob());
    const loadModel = loading(model);
    const options = { store: storeWith(readBlob), project, loadModel };
    const { result } = renderHook(() => useEngineModel(options));
    await waitFor(() => expect(result.current.model).toBe(model));
    expect(readBlob).toHaveBeenCalledWith(project.id, project.modelBlobKey);
    expect(new Uint8Array(loadModel.mock.calls[0]![0])).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('R31 a missing file or a model the engine cannot read leaves the model null', async () => {
    const project = sampleProjectRecord();
    const missing = { store: storeWith(async () => null), project, loadModel: loading(fakeModel()) };
    const unreadable = { store: storeWith(async () => blob()), project, loadModel: vi.fn<EngineModelOptions['loadModel']>(async () => ({ ok: false, error: { code: 'invalid-model', message: 'bad' } as never })) };
    const first = renderHook(() => useEngineModel(missing));
    const second = renderHook(() => useEngineModel(unreadable));
    await waitFor(() => expect(unreadable.loadModel).toHaveBeenCalled());
    expect(first.result.current.model).toBeNull();
    expect(second.result.current.model).toBeNull();
    expect(missing.loadModel).not.toHaveBeenCalled();
  });

  it('generate R17 swap replaces the model and frees the old one', async () => {
    const first = fakeModel();
    const second = fakeModel();
    const options = { store: storeWith(async () => blob()), project: sampleProjectRecord(), loadModel: loading(first) };
    const { result } = renderHook(() => useEngineModel(options));
    await waitFor(() => expect(result.current.model).toBe(first));
    act(() => result.current.swap(second));
    expect(result.current.model).toBe(second);
    expect(first.geometry.dispose).toHaveBeenCalledTimes(1);
    expect(second.geometry.dispose).not.toHaveBeenCalled();
  });

  it('R34 unmounting frees the model that is in use, including a swapped one', async () => {
    const first = fakeModel();
    const second = fakeModel();
    const options = { store: storeWith(async () => blob()), project: sampleProjectRecord(), loadModel: loading(first) };
    const { result, unmount } = renderHook(() => useEngineModel(options));
    await waitFor(() => expect(result.current.model).toBe(first));
    act(() => result.current.swap(second));
    unmount();
    expect(second.geometry.dispose).toHaveBeenCalledTimes(1);
  });

  it('R34 a model that finishes loading after the view was left is freed, not kept', async () => {
    const late = fakeModel();
    let finish: (value: { ok: true; value: LoadedModel }) => void = () => undefined;
    const loadModel = vi.fn<EngineModelOptions['loadModel']>(() => new Promise((resolve) => (finish = resolve)));
    const options = { store: storeWith(async () => blob()), project: sampleProjectRecord(), loadModel };
    const { unmount } = renderHook(() => useEngineModel(options));
    await waitFor(() => expect(loadModel).toHaveBeenCalled());
    unmount();
    finish({ ok: true, value: late });
    await waitFor(() => expect(late.geometry.dispose).toHaveBeenCalledTimes(1));
  });
});

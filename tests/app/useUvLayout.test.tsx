// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useUvLayout } from '../../src/app/uv/useUvLayout';
import { CLEAN_OVERLAP, quadModel } from './uvLayoutFixtures';

afterEach(cleanup);

const project = (id = 'p1') => ({ id, modelBlobKey: `${id}.glb` });

function setup(overrides: { readBlob?: unknown; loadModel?: unknown } = {}) {
  const readBlob = (overrides.readBlob ?? vi.fn(async () => new Blob([new Uint8Array([1, 2, 3])]))) as ReturnType<typeof vi.fn>;
  const loadModel = (overrides.loadModel ?? vi.fn(async () => ({ ok: true as const, value: quadModel() }))) as ReturnType<typeof vi.fn>;
  const checkUvOverlap = vi.fn(() => CLEAN_OVERLAP);
  const deps = { store: { readBlob }, loadModel, checkUvOverlap } as never as Parameters<typeof useUvLayout>[0];
  return { deps, readBlob, loadModel, checkUvOverlap };
}

describe('useUvLayout', () => {
  it('R7 reads nothing until the tab is active, then loads the model and gives its layout', async () => {
    const { deps, readBlob, loadModel } = setup();
    const { result, rerender } = renderHook((props: { active: boolean }) => useUvLayout({ ...deps, active: props.active, project: project() }), { initialProps: { active: false } });
    await Promise.resolve();
    expect(readBlob).not.toHaveBeenCalled();
    expect(result.current).toEqual({ status: 'idle' });
    rerender({ active: true });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(readBlob).toHaveBeenCalledWith('p1', 'p1.glb');
    expect(new Uint8Array(loadModel.mock.calls[0]![0] as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
    expect(result.current.status === 'ready' && result.current.layout.hasUvs).toBe(true);
  });

  it('R7 nothing is read without a project', async () => {
    const { deps, readBlob } = setup();
    const { result } = renderHook(() => useUvLayout({ ...deps, active: true, project: null }));
    await Promise.resolve();
    expect(readBlob).not.toHaveBeenCalled();
    expect(result.current).toEqual({ status: 'idle' });
  });

  it('R7 the layout is read once; leaving and returning to the tab does not read again', async () => {
    const { deps, readBlob } = setup();
    const { result, rerender } = renderHook((props: { active: boolean }) => useUvLayout({ ...deps, active: props.active, project: project() }), { initialProps: { active: true } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    rerender({ active: false });
    rerender({ active: true });
    expect(result.current.status).toBe('ready');
    expect(readBlob).toHaveBeenCalledTimes(1);
  });

  it('R7 a missing model file gives a plain message', async () => {
    const { deps, loadModel } = setup({ readBlob: vi.fn(async () => null) });
    const { result } = renderHook(() => useUvLayout({ ...deps, active: true, project: project() }));
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', message: 'The model file for this project is missing.' }));
    expect(loadModel).not.toHaveBeenCalled();
  });

  it('R7 a model the engine cannot read gives the engine message', async () => {
    const { deps } = setup({ loadModel: vi.fn(async () => ({ ok: false, error: { code: 'model-invalid', message: 'This model is not valid.' } })) });
    const { result } = renderHook(() => useUvLayout({ ...deps, active: true, project: project() }));
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', message: 'This model is not valid.' }));
  });

  it('R7 an engine call that throws gives a plain message instead of staying on "loading"', async () => {
    const { deps } = setup({ loadModel: vi.fn(async () => { throw new Error('boom'); }) });
    const { result } = renderHook(() => useUvLayout({ ...deps, active: true, project: project() }));
    await waitFor(() => expect(result.current).toEqual({ status: 'failed', message: 'The UV layout could not be read.' }));
  });

  it('R7 another project is read again, and a slow answer for the old one is ignored', async () => {
    let releaseOld: (blob: unknown) => void = () => undefined;
    const readBlob = vi
      .fn()
      .mockImplementationOnce(() => new Promise<unknown>((resolve) => (releaseOld = resolve)))
      .mockImplementation(async () => new Blob([new Uint8Array([9])]));
    const secondModel = quadModel(false);
    const loadModel = vi.fn(async (glb: ArrayBuffer) => ({ ok: true as const, value: glb.byteLength === 1 ? secondModel : quadModel() }));
    const { deps } = setup({ readBlob, loadModel });
    const { result, rerender } = renderHook((props: { id: string }) => useUvLayout({ ...deps, active: true, project: project(props.id) }), { initialProps: { id: 'old' } });
    await waitFor(() => expect(readBlob).toHaveBeenCalledTimes(1));
    rerender({ id: 'new' });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.status === 'ready' && result.current.layout.hasUvs).toBe(false);
    const oldBlob = { arrayBuffer: vi.fn(async () => new ArrayBuffer(2)) };
    releaseOld(oldBlob);
    await act(async () => {
      for (let hop = 0; hop < 5; hop += 1) await Promise.resolve(); // the old answer arrives and is dropped
    });
    expect(oldBlob.arrayBuffer).not.toHaveBeenCalled();
    expect(result.current.status).toBe('ready');
    expect(result.current.status === 'ready' && result.current.layout.hasUvs).toBe(false);
    expect(loadModel).toHaveBeenCalledTimes(1);
  });

  it('R7 leaving while the file is being read does not run the engine', async () => {
    let release: (bytes: ArrayBuffer) => void = () => undefined;
    const arrayBuffer = vi.fn(() => new Promise<ArrayBuffer>((resolve) => (release = resolve)));
    const { deps, loadModel } = setup({ readBlob: vi.fn(async () => ({ arrayBuffer })) });
    const { unmount } = renderHook(() => useUvLayout({ ...deps, active: true, project: project() }));
    await waitFor(() => expect(arrayBuffer).toHaveBeenCalled());
    unmount();
    release(new ArrayBuffer(3));
    await Promise.resolve();
    await Promise.resolve();
    expect(loadModel).not.toHaveBeenCalled();
  });
});

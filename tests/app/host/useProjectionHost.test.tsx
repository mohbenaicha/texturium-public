// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { BufferGeometry, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useProjectionHost, type ProjectionHostOptions } from '../../../src/app/host/useProjectionHost';
import type { BakeResult, LoadedModel, SetImages } from '../../../src/projection/engine';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { storeFailure, type StoreResult } from '../../../src/projects/storeError';
import { sampleProjectRecord } from '../../projects/projectFixtures';
import { sampleNewSet } from '../../projects/store/storeFixtures';
import { storeWithFullProject } from '../../projects/zip/zipFixtures';

afterEach(cleanup);

const SET: SavedSetRecord = { ...sampleNewSet('set-1'), schemaVersion: 1, projectId: 'p1' };
const MODEL: LoadedModel = { geometry: new BufferGeometry(), meshRecord: { id: 'm', name: 'm', vertexCount: 1, triangleCount: 1, uvSource: 'file' }, bounds: { center: new Vector3(), radius: 1 } };
const BAKE = { pixels: new Uint8ClampedArray(4), sizePx: 1024, fillStats: {} } as unknown as BakeResult;
const ok = { ok: true as const, value: undefined };

function harness(patch: { store?: Record<string, unknown>; options?: Partial<ProjectionHostOptions> } = {}) {
  const session = {
    exportState: vi.fn(() => ({ ok: true as const, value: { layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }, changedBrushTiles: [] } })),
    dispose: vi.fn(),
    rebuild: vi.fn<() => Promise<{ ok: true; value: undefined } | { ok: false; error: { code: string; message: string } }>>(async () => ok),
  };
  const restoreListeners = new Set<() => void>();
  const viewport = {
    renderer: { capabilities: { maxTextureSize: 1024 } },
    on: (event: string, listener: () => void) => {
      if (event === 'context-restored') restoreListeners.add(listener);
      return () => restoreListeners.delete(listener);
    },
  };
  const store = {
    loadProject: vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), setIds: ['set-1'] } })),
    loadSet: vi.fn(async () => ({ ok: true as const, value: SET })),
    readBlob: vi.fn(async () => new Blob(['png'])),
    loadBrushTiles: vi.fn(async () => ({ ok: true as const, value: [] })),
    saveLayerValues: vi.fn<() => Promise<StoreResult<void>>>(async () => ok),
    saveBrushTiles: vi.fn<() => Promise<StoreResult<void>>>(async () => ok),
    saveBake: vi.fn<() => Promise<StoreResult<{ id: string }>>>(async () => ({ ok: true, value: { id: 'pic-1' } })),
    applyPicture: vi.fn<() => Promise<StoreResult<void>>>(async () => ok),
    ...patch.store,
  };
  const deps = {
    // like the engine, it opens the set's images through the given SetImages and fails when one cannot be opened
    createSession: vi.fn(async (...args: unknown[]) => {
      const images = args[3] as SetImages;
      for (let index = 0; index < images.sizes.length; index++) {
        const opened = await images.open(index);
        if (!opened.ok) return opened;
      }
      return { ok: true as const, value: session };
    }),
    decodeImage: vi.fn(async () => ({ close: vi.fn() }) as unknown as ImageBitmap),
    encodePng: vi.fn(async () => new Blob(['encoded'])),
    waitForPaint: vi.fn<() => Promise<void>>(async () => undefined),
  };
  const options = {
    store,
    projectId: 'p1',
    viewport,
    engineModel: MODEL,
    canWrite: true,
    taskRunning: false,
    reportFull: vi.fn(),
    materials: [{ index: 0, name: 'Body' }, { index: 1, name: 'Cloth' }],
    onPicturesChanged: vi.fn(),
    deps,
    ...patch.options,
  } as unknown as ProjectionHostOptions;
  return { store, deps, session, options, restoreContext: () => restoreListeners.forEach((listener) => listener()) };
}

async function openSet(h: ReturnType<typeof harness>) {
  const hook = renderHook((props: ProjectionHostOptions) => useProjectionHost(props), { initialProps: h.options });
  await waitFor(() => expect(hook.result.current.rows).toHaveLength(1));
  await act(async () => {
    await hook.result.current.enter('set-1');
  });
  return hook;
}

describe('useProjectionHost with the real store (projects R10)', () => {
  it('projects R10 opening the project lists its sets and reads no image; entering a set reads that set\'s image and no other', async () => {
    const { store, blobs, projectId } = await storeWithFullProject();
    const get = vi.spyOn(blobs, 'get');
    const h = harness({ options: { store: store as never, projectId } });
    const hook = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(hook.result.current.rows).toHaveLength(2));
    expect(get).not.toHaveBeenCalled();
    await act(async () => {
      await hook.result.current.enter('set-1');
    });
    expect(hook.result.current.open?.set.id).toBe('set-1');
    expect(get.mock.calls.map(([, key]) => key)).toEqual(['sets/set-1/images/0']);
  });
});

describe('useProjectionHost context loss (viewport R23)', () => {
  it('viewport R23 a restored context rebuilds the open set\'s session, and a restore with no set open rebuilds nothing', async () => {
    const h = harness();
    const hook = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(hook.result.current.rows).toHaveLength(1));
    act(() => h.restoreContext());
    expect(h.session.rebuild).not.toHaveBeenCalled();
    await act(async () => {
      await hook.result.current.enter('set-1');
    });
    await act(async () => h.restoreContext());
    expect(h.session.rebuild).toHaveBeenCalledOnce();
    expect(hook.result.current.modeError).toBeNull();
  });

  it('viewport R23 a failed rebuild shows its message as the mode error and the set can still be left', async () => {
    const h = harness();
    h.session.rebuild.mockResolvedValue({ ok: false, error: { code: 'out-of-memory', message: 'Not enough graphics memory.' } });
    const hook = await openSet(h);
    await act(async () => h.restoreContext());
    await waitFor(() => expect(hook.result.current.modeError).toBe('Not enough graphics memory.'));
    let left = false;
    await act(async () => {
      left = await hook.result.current.leave('exit');
    });
    expect(left).toBe(true);
    expect(hook.result.current.open).toBeNull();
  });

  it('viewport-layout R35 entering is true while the set is built and false once it is open', async () => {
    let paint: () => void = () => undefined;
    const h = harness();
    h.deps.waitForPaint.mockImplementation(() => new Promise<void>((resolve) => void (paint = resolve)));
    const hook = renderHook((props: ProjectionHostOptions) => useProjectionHost(props), { initialProps: h.options });
    await waitFor(() => expect(hook.result.current.rows).toHaveLength(1));
    expect(hook.result.current.entering).toBe(false);
    let entered: Promise<void> = Promise.resolve();
    act(() => {
      entered = hook.result.current.enter('set-1');
    });
    await waitFor(() => expect(hook.result.current.entering).toBe(true));
    expect(h.deps.createSession).not.toHaveBeenCalled(); // the frame is painted first
    await act(async () => {
      paint();
      await entered;
    });
    expect(hook.result.current.entering).toBe(false);
    expect(hook.result.current.open).not.toBeNull();
  });

  it('viewport R23 a restore that comes while the set is being left (Exit waiting for storage) starts no rebuild', async () => {
    let finishSave: () => void = () => undefined;
    const h = harness({ store: { saveLayerValues: vi.fn(() => new Promise<StoreResult<void>>((resolve) => void (finishSave = () => resolve(ok)))) } });
    const hook = await openSet(h);
    let leaving: Promise<boolean> = Promise.resolve(false);
    act(() => {
      leaving = hook.result.current.leave('exit');
    });
    await waitFor(() => expect(hook.result.current.busy).toBe(true));
    await act(async () => h.restoreContext());
    expect(h.session.rebuild).not.toHaveBeenCalled();
    await act(async () => {
      finishSave();
      await leaving;
    });
    expect(hook.result.current.open).toBeNull();
    expect(h.session.rebuild).not.toHaveBeenCalled(); // the leave succeeded: nothing is left to rebuild
  });

  it('viewport R23 when that leave then fails and the set stays open, the missed restore rebuilds it then', async () => {
    let finishSave: (result: StoreResult<void>) => void = () => undefined;
    const h = harness({ store: { saveLayerValues: vi.fn(() => new Promise<StoreResult<void>>((resolve) => void (finishSave = resolve))) } });
    const hook = await openSet(h);
    let leaving: Promise<boolean> = Promise.resolve(false);
    act(() => {
      leaving = hook.result.current.leave('exit');
    });
    await waitFor(() => expect(hook.result.current.busy).toBe(true));
    await act(async () => h.restoreContext());
    expect(h.session.rebuild).not.toHaveBeenCalled();
    await act(async () => {
      finishSave(storeFailure('quota-exceeded', 'No space.'));
      await leaving;
    });
    expect(hook.result.current.open).not.toBeNull();
    await waitFor(() => expect(h.session.rebuild).toHaveBeenCalledOnce());
  });
});

describe('useProjectionHost (mode R31)', () => {
  it('R31 the project\'s sets are listed once the view opens', async () => {
    const h = harness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toEqual([{ ok: true, set: SET }]));
    expect(result.current.open).toBeNull();
  });

  it('R31 Enter opens the set with its session, and the bake size is the atlas kept within the renderer', async () => {
    const h = harness();
    const { result } = await openSet(h);
    expect(result.current.open).toEqual({ set: SET, session: h.session });
    expect(result.current.busy).toBe(false);
    expect(result.current.bakeSizePx).toBe(1024); // atlas 2048, renderer 1024
  });

  it('R31 a double click enters once, and a second Enter while a set is open does nothing', async () => {
    const h = harness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    await act(async () => {
      await Promise.all([result.current.enter('set-1'), result.current.enter('set-1')]);
    });
    await act(async () => {
      await result.current.enter('set-1');
    });
    expect(h.deps.createSession).toHaveBeenCalledTimes(1);
  });

  it('R31 a failed entry keeps normal mode and gives the message', async () => {
    const h = harness({ store: { readBlob: vi.fn(async () => null) } });
    const { result } = await openSet(h);
    expect(result.current.open).toBeNull();
    expect(result.current.enterError?.message).toBe('The image of this projection set is missing.');
    expect(result.current.busy).toBe(false);
  });

  it('R31 a set that finishes opening after the view was left is disposed, not kept', async () => {
    const h = harness();
    let finish: (value: { ok: true; value: typeof h.session }) => void = () => undefined;
    h.deps.createSession.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
    const { result, unmount } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    let entering: Promise<void> = Promise.resolve();
    act(() => {
      entering = result.current.enter('set-1');
    });
    await waitFor(() => expect(h.deps.createSession).toHaveBeenCalled());
    unmount();
    finish({ ok: true, value: h.session });
    await entering;
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
  });

  it('R3 an engine error from the open mode is kept for the app to show, and cleared on leaving', async () => {
    const h = harness();
    const { result } = await openSet(h);
    act(() => result.current.reportModeError({ code: 'out-of-memory', message: 'Out of memory.' }));
    expect(result.current.modeError).toBe('Out of memory.');
    await act(async () => {
      await result.current.leave('exit');
    });
    expect(result.current.modeError).toBeNull();
  });

  it('R31 a set that Generate just made opens directly, and the list is read again', async () => {
    const h = harness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    const reads = h.store.loadSet.mock.calls.length;
    let entered = false;
    act(() => {
      entered = result.current.enterGenerated(SET, h.session as never);
    });
    expect(entered).toBe(true);
    await waitFor(() => expect(result.current.open?.set).toBe(SET)); // once its start image has been handed over (engine R56)
    await waitFor(() => expect(h.store.loadSet.mock.calls.length).toBeGreaterThan(reads));
  });
});

describe('useProjectionHost (mode R33)', () => {
  it('R33 read-only: Enter and a generated entry are refused, the given session is disposed, and the reason is shown', async () => {
    const h = harness({ options: { canWrite: false } });
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    await act(async () => {
      await result.current.enter('set-1');
    });
    let entered = true;
    act(() => {
      entered = result.current.enterGenerated(SET, h.session as never);
    });
    expect(entered).toBe(false);
    expect(h.deps.createSession).not.toHaveBeenCalled();
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBeNull();
    expect(result.current.disabledReason).toBe('This project is open in another tab.');
  });

  it('R33 while Generate or Generate UV runs, Enter is refused with the wait reason', async () => {
    const h = harness({ options: { taskRunning: true } });
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    await act(async () => {
      await result.current.enter('set-1');
    });
    expect(h.deps.createSession).not.toHaveBeenCalled();
    expect(result.current.disabledReason).toBe('Wait for the current task to finish.');
  });

  it('R33 a generated entry is refused, and its session disposed, while another set is open', async () => {
    const h = harness();
    const { result } = await openSet(h);
    const other = { dispose: vi.fn() };
    let entered = true;
    act(() => {
      entered = result.current.enterGenerated(SET, other as never);
    });
    expect(entered).toBe(false);
    expect(other.dispose).toHaveBeenCalledTimes(1);
    expect(result.current.open?.session).toBe(h.session);
  });
});

describe('useProjectionHost (mode R35)', () => {
  // the project lists its set until deleteSet ran, then none
  function deletingHarness(deleteSet: () => Promise<StoreResult<void>>, patch: { options?: Partial<ProjectionHostOptions> } = {}) {
    let removed = false;
    const deleteSetMock = vi.fn<ProjectStore['deleteSet']>(async () => {
      const result = await deleteSet();
      if (result.ok) removed = true;
      return result;
    });
    const h = harness({
      ...patch,
      store: { deleteSet: deleteSetMock, loadProject: vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), setIds: removed ? [] : ['set-1'] } })) },
    });
    return { ...h, deleteSet: deleteSetMock };
  }

  it('R35 removeSet deletes the set with the store and reads the rows again; the set\'s bake is a picture of the project and is left alone (textures R14)', async () => {
    const h = deletingHarness(async () => ok);
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    await act(async () => {
      await result.current.removeSet('set-1');
    });
    expect(h.deleteSet).toHaveBeenCalledWith('set-1', 'p1');
    expect(result.current.rows).toHaveLength(0);
    expect(h.options.onPicturesChanged).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
    expect(result.current.enterError).toBeNull();
  });

  it('R35 removeSet is busy while it works, so Enter is refused with the wait reason and a second delete does nothing', async () => {
    let finish: () => void = () => undefined;
    const h = deletingHarness(() => new Promise<StoreResult<void>>((resolve) => { finish = () => resolve(ok); }));
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    let first: Promise<void> = Promise.resolve();
    act(() => {
      first = result.current.removeSet('set-1');
    });
    expect(result.current.disabledReason).toBe('Wait for the current task to finish.');
    await act(async () => {
      await result.current.removeSet('set-1');
      await result.current.enter('set-1');
    });
    expect(h.deleteSet).toHaveBeenCalledTimes(1);
    expect(h.deps.createSession).not.toHaveBeenCalled(); // Enter is refused while a delete runs
    await act(async () => {
      finish();
      await first;
    });
    expect(result.current.busy).toBe(false);
  });

  // the stored project lists set-1 until deleteSet ran; `rereads` can hold a read of the project back
  function slowRereadHarness() {
    let removed = false;
    const holds: Array<() => void> = [];
    let hold = false;
    const loadProject = vi.fn(async () => {
      const listed = removed ? [] : ['set-1'];
      if (hold) await new Promise<void>((resolve) => holds.push(resolve));
      return { ok: true as const, value: { ...sampleProjectRecord(), setIds: listed } };
    });
    const deleteSet = vi.fn<ProjectStore['deleteSet']>(async () => {
      removed = true;
      return ok;
    });
    const h = harness({ store: { deleteSet, loadProject } });
    return {
      ...h,
      deleteSet,
      loadProject,
      holdReads: () => void (hold = true), // later reads wait until releaseReads
      stopHolding: () => void (hold = false), // later reads answer at once; the ones waiting keep waiting
      releaseReads: () => {
        hold = false;
        holds.splice(0).forEach((release) => release());
      },
    };
  }

  it('R35 the host stays busy until the rows are read again: an Enter or a second delete meanwhile does nothing', async () => {
    const h = slowRereadHarness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    h.holdReads();
    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = result.current.removeSet('set-1');
    });
    await waitFor(() => expect(h.deleteSet).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(h.loadProject).toHaveBeenCalledTimes(2)); // the read after the delete, held back
    expect(result.current.busy).toBe(true);
    await act(async () => {
      await result.current.enter('set-1');
      await result.current.removeSet('set-1');
    });
    expect(h.deps.createSession).not.toHaveBeenCalled();
    expect(h.deleteSet).toHaveBeenCalledTimes(1);
    await act(async () => {
      h.releaseReads();
      await removing;
    });
    expect(result.current.busy).toBe(false);
    expect(result.current.rows).toHaveLength(0);
  });

  it('R35 an older read of the rows that ends after the delete cannot bring the deleted row back', async () => {
    const h = slowRereadHarness();
    h.holdReads();
    const { result } = renderHook(() => useProjectionHost(h.options)); // its first read (set-1 still listed) is held back
    await waitFor(() => expect(h.loadProject).toHaveBeenCalledTimes(1));
    h.stopHolding(); // the delete's own read finishes at once
    await act(async () => {
      await result.current.removeSet('set-1');
    });
    expect(result.current.rows).toHaveLength(0);
    await act(async () => {
      h.releaseReads(); // the first read ends now, with the old list
    });
    expect(result.current.rows).toHaveLength(0);
  });

  it('R35 a failed delete reads the rows again, because some of its files may be gone', async () => {
    const h = deletingHarness(async () => storeFailure('storage-unavailable', 'The disk is not available.'));
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    const before = h.store.loadProject.mock.calls.length;
    await act(async () => {
      await result.current.removeSet('set-1');
    });
    expect(h.store.loadProject.mock.calls.length).toBeGreaterThan(before);
    expect(result.current.enterError?.message).toBe('The disk is not available.');
  });

  it('R35 when the view is left while the rows are read again, the Textures tab is not reloaded', async () => {
    const h = slowRereadHarness();
    const { result, unmount } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    h.holdReads();
    let removing: Promise<void> = Promise.resolve();
    act(() => {
      removing = result.current.removeSet('set-1');
    });
    await waitFor(() => expect(h.loadProject).toHaveBeenCalledTimes(2));
    unmount();
    await act(async () => {
      h.releaseReads();
      await removing;
    });
    expect(h.options.onPicturesChanged).not.toHaveBeenCalled();
  });

  it('R35 removeSet is refused when the project is read-only, a task runs, or a set is open', async () => {
    for (const patch of [{ canWrite: false }, { taskRunning: true }]) {
      const h = deletingHarness(async () => ok, { options: patch });
      const { result, unmount } = renderHook(() => useProjectionHost(h.options));
      await waitFor(() => expect(result.current.rows).toHaveLength(1));
      await act(async () => {
        await result.current.removeSet('set-1');
      });
      expect(h.deleteSet).not.toHaveBeenCalled();
      unmount();
    }
    const h = deletingHarness(async () => ok);
    const hook = await openSet(h);
    await act(async () => {
      await hook.result.current.removeSet('set-1');
    });
    expect(h.deleteSet).not.toHaveBeenCalled();
  });

  it('R35 a refused store shows its message like an entry failure, keeps the row, and does not reload the Textures tab', async () => {
    const h = deletingHarness(async () => storeFailure('storage-unavailable', 'The disk is not available.'));
    const { result } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    await act(async () => {
      await result.current.removeSet('set-1');
    });
    expect(result.current.enterError?.message).toBe('The disk is not available.');
    expect(result.current.rows).toHaveLength(1);
    expect(h.options.onPicturesChanged).not.toHaveBeenCalled();
    expect(result.current.busy).toBe(false);
  });
});

describe('useProjectionHost (mode R30, R32)', () => {
  it('R32 Exit saves the engine state, then disposes the session and closes the mode', async () => {
    const h = harness();
    const order: string[] = [];
    h.store.saveLayerValues.mockImplementation(async () => {
      order.push('saved');
      return ok;
    });
    h.session.dispose.mockImplementation(() => order.push('disposed'));
    const { result } = await openSet(h);
    await act(async () => {
      expect(await result.current.leave('exit')).toBe(true);
    });
    expect(order).toEqual(['saved', 'disposed']);
    expect(result.current.open).toBeNull();
    expect(h.options.onPicturesChanged).not.toHaveBeenCalled();
  });

  it('engine R39 Exit keeps the set: it stays in the list with its record unchanged and can be entered again', async () => {
    const h = harness();
    const { result } = await openSet(h);
    const before = result.current.rows;
    await act(async () => {
      expect(await result.current.leave('exit')).toBe(true);
    });
    expect(result.current.open).toBeNull();
    expect(result.current.rows).toEqual(before);
    expect(result.current.rows).toEqual([{ ok: true, set: SET }]);
    await act(async () => {
      await result.current.enter('set-1');
    });
    expect(result.current.open?.set).toEqual(SET);
  });

  it('R32 Bake stores the encoded picture, applies it to every material, disposes, and has the project\'s pictures read again (textures R12)', async () => {
    const h = harness();
    const { result } = await openSet(h);
    await act(async () => {
      expect(await result.current.leave('bake', BAKE)).toBe(true);
    });
    expect(h.deps.encodePng).toHaveBeenCalledWith(BAKE);
    expect(h.store.saveBake).toHaveBeenCalledWith('set-1', expect.any(Blob), 1024);
    expect(h.store.applyPicture).toHaveBeenCalledWith('p1', 'pic-1', [{ materialIndex: 0, materialName: 'Body' }, { materialIndex: 1, materialName: 'Cloth' }]);
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(h.options.onPicturesChanged).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBeNull();
    expect(result.current.modeError).toBeNull();
  });

  it('textures R12 a bake that is stored but cannot be applied leaves the set and says to apply it from the Materials tab', async () => {
    const h = harness({ store: { applyPicture: vi.fn(async () => storeFailure('storage-unavailable', 'No storage.')) } });
    const { result } = await openSet(h);
    await act(async () => {
      expect(await result.current.leave('bake', BAKE)).toBe(true);
    });
    expect(result.current.open).toBeNull();
    expect(result.current.modeError).toBe('The bake was saved but could not be applied. Apply it from the Materials tab.');
    expect(h.options.onPicturesChanged).toHaveBeenCalledTimes(1); // the picture is stored, so the list must show it
  });

  it('R30 edits reach the store as layer values and a quota failure raises the storage warning', async () => {
    const h = harness({ store: { saveLayerValues: vi.fn(async () => storeFailure('quota-exceeded', 'Full')) } });
    const { result } = await openSet(h);
    act(() => result.current.noteEdited());
    await act(async () => {
      await result.current.leave('exit');
    });
    expect(h.store.saveLayerValues).toHaveBeenCalledWith('set-1', { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
    expect(h.options.reportFull).toHaveBeenCalled();
  });

  it('engine R69 an edit whose release is still on its way is read once the tiles are back', async () => {
    const h = harness();
    const { result } = await openSet(h);
    let arrive = (): void => undefined;
    const session = Object.assign(h.session, { settling: true, settled: () => new Promise<void>((resolve) => (arrive = resolve)) });
    act(() => result.current.noteEdited());
    expect(h.session.exportState).not.toHaveBeenCalled();
    session.settling = false;
    await act(async () => arrive());
    expect(h.session.exportState).toHaveBeenCalledTimes(1);
  });

  it('engine R70 a tab hidden while a release is on its way reads the state and writes it at once', async () => {
    const h = harness();
    const { result } = await openSet(h);
    Object.assign(h.session, { settling: true, settled: () => new Promise<void>(() => undefined) });
    act(() => result.current.noteEdited());
    try {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'));
      });
      expect(h.session.exportState).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(h.store.saveLayerValues).toHaveBeenCalled());
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
    }
  });

  it('engine R69 an edit made while an earlier release is awaited is not read in the middle of the next release', async () => {
    const h = harness();
    const { result } = await openSet(h);
    const arrivals: (() => void)[] = [];
    const session = Object.assign(h.session, { settling: true, settled: () => new Promise<void>((resolve) => arrivals.push(resolve)) });
    act(() => result.current.noteEdited());
    await act(async () => arrivals.shift()!()); // another release is on its way again
    expect(h.session.exportState).not.toHaveBeenCalled();
    session.settling = false;
    await act(async () => arrivals.shift()!());
    expect(h.session.exportState).toHaveBeenCalledTimes(1);
  });

  it('R30 R34 turning the page hidden writes the pending edit at once while a set is open, and the listener is removed when the set is left', async () => {
    const hide = (): void => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    const added = vi.spyOn(document, 'addEventListener');
    const removed = vi.spyOn(document, 'removeEventListener');
    try {
      const h = harness();
      const { result } = await openSet(h);
      const listener = added.mock.calls.find(([type]) => type === 'visibilitychange')?.[1];
      expect(listener).toBeDefined(); // attached while the set is open
      act(() => result.current.noteEdited());
      expect(h.store.saveLayerValues).not.toHaveBeenCalled(); // debounced
      await act(async () => hide());
      await waitFor(() => expect(h.store.saveLayerValues).toHaveBeenCalledWith('set-1', { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }));
      expect(removed.mock.calls.some(([type, fn]) => type === 'visibilitychange' && fn === listener)).toBe(false);
      await act(async () => {
        await result.current.leave('exit');
      });
      expect(removed.mock.calls.some(([type, fn]) => type === 'visibilitychange' && fn === listener)).toBe(true); // detached on leaving
    } finally {
      delete (document as unknown as Record<string, unknown>).visibilityState;
      added.mockRestore();
      removed.mockRestore();
    }
  });

  it('R32 a full store keeps the session open and offers Retry, which saves and leaves', async () => {
    const h = harness();
    let full = true;
    h.store.saveLayerValues.mockImplementation(async () => (full ? storeFailure('quota-exceeded', 'There is not enough space.') : ok));
    const { result } = await openSet(h);
    await act(async () => {
      expect(await result.current.leave('exit')).toBe(false);
    });
    expect(h.session.dispose).not.toHaveBeenCalled();
    expect(result.current.open).not.toBeNull();
    expect(result.current.leaveFailure?.error.message).toBe('There is not enough space.');
    full = false;
    await act(async () => {
      await result.current.retry();
    });
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(result.current.open).toBeNull();
    expect(result.current.leaveFailure).toBeNull();
  });

  it('R32 a failed Bake retries as a Bake, with the same result', async () => {
    const h = harness();
    h.store.saveBake.mockResolvedValueOnce(storeFailure('quota-exceeded', 'No space.'));
    const { result } = await openSet(h);
    await act(async () => {
      await result.current.leave('bake', BAKE);
    });
    await act(async () => {
      await result.current.retry();
    });
    expect(h.store.saveBake).toHaveBeenCalledTimes(2);
    expect(h.deps.encodePng).toHaveBeenLastCalledWith(BAKE);
    expect(result.current.open).toBeNull();
  });

  it('R32 "Leave without saving" disposes the session and writes nothing more', async () => {
    const h = harness({ store: { saveLayerValues: vi.fn(async () => storeFailure('quota-exceeded', 'Full')) } });
    const { result } = await openSet(h);
    await act(async () => {
      await result.current.leave('exit');
    });
    const writes = h.store.saveLayerValues.mock.calls.length;
    await act(async () => {
      result.current.discard();
    });
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(h.store.saveLayerValues.mock.calls.length).toBe(writes);
    expect(result.current.open).toBeNull();
    expect(result.current.leaveFailure).toBeNull();
  });
});

describe('useProjectionHost (mode R34)', () => {
  it('R34 unmounting hands the state to the saver and disposes the session before any write finishes', async () => {
    const h = harness();
    const order: string[] = [];
    h.session.exportState.mockImplementation(() => {
      order.push('exported');
      return { ok: true as const, value: { layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }, changedBrushTiles: [] } };
    });
    h.session.dispose.mockImplementation(() => order.push('disposed'));
    h.store.saveLayerValues.mockImplementation(async () => {
      order.push('saved');
      return ok;
    });
    const { unmount } = await openSet(h);
    unmount();
    expect(order).toEqual(['exported', 'disposed']); // the write is still to come
    await waitFor(() => expect(order).toEqual(['exported', 'disposed', 'saved']));
  });

  it('R34 a save that fails after the view was left reports only the storage warning', async () => {
    const h = harness({ store: { saveLayerValues: vi.fn(async () => storeFailure('storage-unavailable', 'Gone')) } });
    const { unmount } = await openSet(h);
    unmount();
    await waitFor(() => expect(h.options.reportFull).toHaveBeenCalled());
  });

  it('R34 opening another project does the same and shows nothing of the old one', async () => {
    const h = harness();
    const { result, rerender } = await openSet(h);
    rerender({ ...h.options, projectId: 'p2' });
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(h.store.saveLayerValues).toHaveBeenCalled());
    expect(result.current.open).toBeNull();
  });

  it('R34 leaving a project with no set open writes nothing and disposes nothing', async () => {
    const h = harness();
    const { result, unmount } = renderHook(() => useProjectionHost(h.options));
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    unmount();
    expect(h.session.dispose).not.toHaveBeenCalled();
    expect(h.store.saveLayerValues).not.toHaveBeenCalled();
  });
});

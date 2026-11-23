// @vitest-environment jsdom
// Engine R56, R57: every way a set opens hands its session the existing texture or masks before anything can bake (a generated set used to bake black).
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { BufferGeometry, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useProjectionHost, type ProjectionHostOptions } from '../../../src/app/host/useProjectionHost';
import type { LoadedModel, SetImages } from '../../../src/projection/engine';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleProjectRecord } from '../../projects/projectFixtures';
import { sampleNewMaskSet, sampleNewSet } from '../../projects/store/storeFixtures';

const reads = vi.hoisted(() => ({ albedo: vi.fn(), labels: vi.fn(), readStartMaps: vi.fn() }));
vi.mock('../../../src/app/host/createStartReaders', () => ({
  createStartReaders: () => ({ readAlbedoStart: reads.albedo, readStartMaps: (...args: unknown[]) => reads.readStartMaps(...args), hiddenTexelsFor: vi.fn(() => null), readExistingLabels: reads.labels }),
}));

afterEach(cleanup);

const ALBEDO_SET: SavedSetRecord = { ...sampleNewSet('set-1'), schemaVersion: 1, projectId: 'p1' }; // atlas 2048
const MASK_SET: SavedSetRecord = { ...sampleNewMaskSet('set-1'), schemaVersion: 1, projectId: 'p1' };
const MODEL: LoadedModel = { geometry: new BufferGeometry(), meshRecord: { id: 'm', name: 'm', vertexCount: 1, triangleCount: 1, uvSource: 'file' }, bounds: { center: new Vector3(), radius: 1 } };
const START = { width: 1024, height: 1024, data: new Uint8ClampedArray(4).fill(7) };
const LABELS = { labels: new Uint8Array(4), palette: [{ label: 0, hex: '#aa2040' }] };

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void; reject: (error: unknown) => void } {
  let resolve: (value: T) => void = () => undefined;
  let reject: (error: unknown) => void = () => undefined;
  const promise = new Promise<T>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

function harness(patch: { canWrite?: boolean; set?: SavedSetRecord; maxTextureSize?: number } = {}) {
  const set = patch.set ?? ALBEDO_SET;
  const session = {
    exportState: vi.fn(() => ({ ok: true as const, value: { layerValues: { v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }, changedBrushTiles: [] } })),
    dispose: vi.fn(),
    rebuild: vi.fn(async () => ({ ok: true as const, value: undefined })),
    setStart: vi.fn(),
    setExistingLabels: vi.fn(),
  };
  const store = {
    loadProject: vi.fn(async () => ({ ok: true as const, value: { ...sampleProjectRecord(), setIds: ['set-1'] } })),
    loadSet: vi.fn(async () => ({ ok: true as const, value: set })),
    readBlob: vi.fn(async () => new Blob(['png'])),
    loadBrushTiles: vi.fn(async () => ({ ok: true as const, value: [] })),
  };
  const deps = {
    createSession: vi.fn(async (...args: unknown[]) => {
      const images = args[3] as SetImages;
      for (let index = 0; index < images.sizes.length; index++) await images.open(index);
      return { ok: true as const, value: session };
    }),
    decodeImage: vi.fn(async () => ({ close: vi.fn() }) as unknown as ImageBitmap),
    encodePng: vi.fn(async () => new Blob(['encoded'])),
    waitForPaint: vi.fn(async () => undefined),
  };
  const options = {
    store,
    projectId: 'p1',
    viewport: { renderer: { capabilities: { maxTextureSize: patch.maxTextureSize ?? 4096 } }, on: () => () => undefined },
    engineModel: MODEL,
    canWrite: patch.canWrite ?? true,
    taskRunning: false,
    reportFull: vi.fn(),
    materials: [{ index: 0, name: 'Body' }],
    onPicturesChanged: vi.fn(),
    deps,
  } as unknown as ProjectionHostOptions;
  return { session, set, options };
}

beforeEach(() => {
  reads.albedo.mockReset();
  reads.labels.mockReset();
  reads.albedo.mockResolvedValue(START);
  reads.labels.mockResolvedValue(LABELS);
});

describe('a set Generate just made (engine R56, R57)', () => {
  it('engine R56 the albedo start is handed to the session before the set opens, and the host stays busy meanwhile', async () => {
    const pending = deferred<typeof START>();
    reads.albedo.mockReturnValue(pending.promise);
    const h = harness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    let entered = false;
    act(() => {
      entered = result.current.enterGenerated(h.set, h.session as never);
    });
    expect(entered).toBe(true);
    expect(result.current.open).toBeNull(); // not open (so no toolbar to bake with) until the start is in
    expect(result.current.busy).toBe(true);
    expect(h.session.dispose).not.toHaveBeenCalled();
    await act(async () => pending.resolve(START));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(h.session.setStart).toHaveBeenCalledTimes(1);
    expect(h.session.setStart).toHaveBeenCalledWith(START);
    expect(result.current.busy).toBe(false);
  });

  it('engine R56 the start is read at the bake size: the largest atlas side, within the renderer limit', async () => {
    const wide = harness({ maxTextureSize: 4096 });
    const first = renderHook(() => useProjectionHost(wide.options));
    act(() => void first.result.current.enterGenerated(wide.set, wide.session as never));
    await waitFor(() => expect(reads.albedo).toHaveBeenCalledWith(2048));
    cleanup();
    reads.albedo.mockClear();
    const narrow = harness({ maxTextureSize: 1024 });
    const second = renderHook(() => useProjectionHost(narrow.options));
    act(() => void second.result.current.enterGenerated(narrow.set, narrow.session as never));
    await waitFor(() => expect(reads.albedo).toHaveBeenCalledWith(1024));
  });

  it('engine R56 an albedo set with nothing in force gets a null start, and the set still opens', async () => {
    reads.albedo.mockResolvedValue(null);
    const h = harness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(h.session.setStart).toHaveBeenCalledWith(null);
  });

  it('engine R56 a start that cannot be read does not keep the set from opening', async () => {
    reads.albedo.mockRejectedValue(new Error('bad image'));
    const h = harness();
    const { result } = renderHook(() => useProjectionHost(h.options));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(h.session.setStart).toHaveBeenCalledWith(null);
  });

  it('engine R57 a mask set gets the existing labels, and no albedo start', async () => {
    const h = harness({ set: MASK_SET });
    const { result } = renderHook(() => useProjectionHost(h.options));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(h.session.setExistingLabels).toHaveBeenCalledWith(LABELS);
    expect(h.session.setStart).not.toHaveBeenCalled();
    expect(reads.albedo).not.toHaveBeenCalled();
  });

  it('engine R57 a mask set with no masks record opens with no labels set', async () => {
    reads.labels.mockResolvedValue(null);
    const h = harness({ set: MASK_SET });
    const { result } = renderHook(() => useProjectionHost(h.options));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(h.session.setExistingLabels).not.toHaveBeenCalled();
  });

  it('mask-mode R14 the masks are saved before the generated set\'s labels are read, as for a set from the list', async () => {
    const order: string[] = [];
    const flush = vi.fn(async () => void order.push('flush'));
    reads.labels.mockImplementation(async () => {
      order.push('read labels');
      return LABELS;
    });
    const h = harness({ set: MASK_SET });
    const { result } = renderHook(() => useProjectionHost({ ...h.options, masks: { flush, bake: vi.fn() } as never }));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(order).toEqual(['flush', 'read labels']);
  });

  it('mask-mode R14 a masks save that fails does not keep a generated set from opening', async () => {
    const h = harness();
    const { result } = renderHook(() => useProjectionHost({ ...h.options, masks: { flush: vi.fn(async () => { throw new Error('disk full'); }), bake: vi.fn() } as never }));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    expect(h.session.setStart).toHaveBeenCalledWith(START);
  });

  it('engine R56 a view left while the start is read disposes the session and opens nothing', async () => {
    const pending = deferred<typeof START>();
    reads.albedo.mockReturnValue(pending.promise);
    const h = harness();
    const { result, unmount } = renderHook(() => useProjectionHost(h.options));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    unmount();
    await act(async () => pending.resolve(START));
    await waitFor(() => expect(h.session.dispose).toHaveBeenCalledTimes(1));
  });

  it('engine R56 a second generated set offered while the first is handed over is refused and disposed', async () => {
    const pending = deferred<typeof START>();
    reads.albedo.mockReturnValue(pending.promise);
    const first = harness();
    const second = harness();
    const { result } = renderHook(() => useProjectionHost(first.options));
    act(() => void result.current.enterGenerated(first.set, first.session as never));
    let entered = true;
    act(() => {
      entered = result.current.enterGenerated(second.set, second.session as never);
    });
    expect(entered).toBe(false);
    expect(second.session.dispose).toHaveBeenCalledTimes(1);
    await act(async () => pending.resolve(START));
    await waitFor(() => expect(result.current.open?.set).toBe(first.set));
    expect(first.session.dispose).not.toHaveBeenCalled();
  });

  it('mode R33 a read-only project refuses the generated set before reading anything', () => {
    const h = harness({ canWrite: false });
    const { result } = renderHook(() => useProjectionHost(h.options));
    let entered = true;
    act(() => {
      entered = result.current.enterGenerated(h.set, h.session as never);
    });
    expect(entered).toBe(false);
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(reads.albedo).not.toHaveBeenCalled();
  });
});

describe('Bake masks through the host (mask-mode R11, R13, mesh edit R30)', () => {
  it('mask-mode R13 the host hands the masks controller the bake with the hidden-texel mask the toolbar was given, and the start maps come from its readers', async () => {
    const readStartMaps = vi.fn(async () => ({ rough: { width: 2, height: 2, channels: 1 as const, data: new Uint8Array(4) }, metal: { width: 2, height: 2, channels: 1 as const, data: new Uint8Array(4) } }));
    reads.readStartMaps = readStartMaps;
    const hidden = Uint8Array.from([1, 0, 0, 0]);
    const bake = vi.fn(async () => ({ ok: true as const, value: undefined }));
    const h = harness({ set: MASK_SET });
    Object.assign(h.options.store, {
      saveLayerValues: vi.fn(async () => ({ ok: true, value: undefined })),
      saveBrushTiles: vi.fn(async () => ({ ok: true, value: undefined })),
      saveBake: vi.fn(async () => ({ ok: true, value: { id: 'pic-1' } })),
      applyPicture: vi.fn(async () => ({ ok: true, value: undefined })),
      markSetBaked: vi.fn(async () => ({ ok: true, value: undefined })),
    });
    const { result } = renderHook(() => useProjectionHost({ ...h.options, masks: { flush: vi.fn(async () => undefined), bake } as never }));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    const result2 = { pixels: new Uint8ClampedArray(16).fill(255), sizePx: 2, touched: new Uint8Array([1, 1, 1, 1]), fillStats: {} } as never;
    let left = false;
    await act(async () => {
      left = await result.current.leave('bake', result2, hidden);
    });
    expect(bake).toHaveBeenCalledTimes(1);
    expect((bake.mock.calls as unknown[][])[0]![0]).toMatchObject({ size: 2, setId: 'set-1', hiddenTexels: hidden });
    expect(left).toBe(true);
    expect(readStartMaps).toHaveBeenCalled();
  });

  it('mask-mode R13 a host with no masks controller refuses the Bake masks and keeps the set open', async () => {
    const h = harness({ set: MASK_SET });
    Object.assign(h.options.store, { saveLayerValues: vi.fn(async () => ({ ok: true, value: undefined })), saveBrushTiles: vi.fn(async () => ({ ok: true, value: undefined })) });
    const { result } = renderHook(() => useProjectionHost(h.options));
    act(() => void result.current.enterGenerated(h.set, h.session as never));
    await waitFor(() => expect(result.current.open?.set).toBe(h.set));
    let left = true;
    await act(async () => {
      left = await result.current.leave('bake', { pixels: new Uint8ClampedArray(16), sizePx: 2, touched: new Uint8Array(4), fillStats: {} } as never);
    });
    expect(left).toBe(false);
    expect(result.current.open?.set).toBe(h.set);
  });
});

describe('a set opened from the list (engine R56)', () => {
  it('engine R56 the start is read at the bake size too', async () => {
    const h = harness({ maxTextureSize: 1024 });
    const { result } = renderHook(() => useProjectionHost(h.options));
    await act(async () => result.current.enter('set-1'));
    await waitFor(() => expect(result.current.open?.set).toEqual(h.set));
    expect(reads.albedo).toHaveBeenCalledWith(1024);
    expect(h.session.setStart).toHaveBeenCalledWith(START);
  });
});

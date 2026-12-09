import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { runEnterSet, type EnterSetDeps } from '../../../src/app/host/enterSetFlow';
import type { BrushTileRecord, LoadedModel, SetImages } from '../../../src/projection/engine';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleNewSet } from '../../projects/store/storeFixtures';

const SET: SavedSetRecord = { ...sampleNewSet('set-1'), schemaVersion: 3, projectId: 'p1' };
const TILES: BrushTileRecord[] = [{ layerIndex: 0, tx: 1, ty: 2, size: 64, halfFloats: new Uint16Array(64 * 64) }];
const MODEL: LoadedModel = { geometry: new BufferGeometry(), meshRecord: { id: 'm', name: 'm', vertexCount: 1, triangleCount: 1, uvSource: 'file' }, bounds: { center: new Vector3(), radius: 1 } };

function harness(patch: { store?: Partial<EnterSetDeps['store']>; createSession?: () => Promise<unknown>; decodeImage?: () => Promise<unknown> } = {}) {
  const bitmap = { close: vi.fn() } as unknown as ImageBitmap;
  const session = { dispose: vi.fn() };
  const raw = {
    store: {
      loadSet: vi.fn(async () => ({ ok: true as const, value: SET })),
      readBlob: vi.fn(async () => new Blob(['png'])),
      loadBrushTiles: vi.fn(async () => ({ ok: true as const, value: TILES })),
      ...patch.store,
    },
    engine: { createSession: vi.fn(patch.createSession ?? (async () => ({ ok: true as const, value: session }))) },
    decodeImage: vi.fn(patch.decodeImage ?? (async () => bitmap)),
    waitForPaint: vi.fn(async () => undefined),
  };
  const deps = { ...raw, renderer: {}, model: MODEL } as unknown as EnterSetDeps;
  return { raw, deps, bitmap, session };
}

describe('runEnterSet (mode R31)', () => {
  it('R31 loads the set and stored tiles into createSession with its images as a SetImages, and returns the set and session', async () => {
    const h = harness();
    const result = await runEnterSet('p1', 'set-1', h.deps);
    expect(result).toEqual({ ok: true, value: { set: SET, session: h.session } });
    expect(h.raw.store.readBlob).not.toHaveBeenCalled(); // custom R21: nothing is decoded until the engine opens an image
    const args = h.raw.engine.createSession.mock.calls[0] as unknown[];
    expect(args.slice(1, 4)).toEqual([MODEL, SET, expect.objectContaining({ sizes: SET.images.map((image) => ({ width: image.width, height: image.height })) })]);
    expect(args[4]).toEqual(TILES);
  });

  it('custom R21 opening an image reads and decodes the stored file of that image', async () => {
    const h = harness();
    await runEnterSet('p1', 'set-1', h.deps);
    const images = (h.raw.engine.createSession.mock.calls[0] as unknown[])[3] as SetImages;
    expect(await images.open(0)).toEqual({ ok: true, value: h.bitmap });
    expect(h.raw.store.readBlob).toHaveBeenCalledWith('p1', SET.images[0]!.blobKey);
  });

  it('custom R21 a missing image file is an open failure, so the engine reports the set image unreadable', async () => {
    const h = harness({ store: { readBlob: vi.fn(async () => null) } });
    await runEnterSet('p1', 'set-1', h.deps);
    const images = (h.raw.engine.createSession.mock.calls[0] as unknown[])[3] as SetImages;
    expect(await images.open(0)).toMatchObject({ ok: false, error: { message: 'The image of this projection set is missing.' } });
  });

  it('custom R21 an image that cannot be decoded is an open failure', async () => {
    const h = harness({ decodeImage: async () => { throw new Error('bad png'); } });
    await runEnterSet('p1', 'set-1', h.deps);
    const images = (h.raw.engine.createSession.mock.calls[0] as unknown[])[3] as SetImages;
    expect(await images.open(0)).toMatchObject({ ok: false, error: { message: 'The image of this projection set could not be read.' } });
  });

  it('viewport-layout R35 waits for a painted frame after the reads and before the engine starts its blocking work', async () => {
    const order: string[] = [];
    const h = harness({
      store: { loadBrushTiles: vi.fn(async () => { order.push('loadBrushTiles'); return { ok: true as const, value: TILES }; }) },
      createSession: async () => { order.push('createSession'); return { ok: true as const, value: {} }; },
    });
    h.raw.waitForPaint.mockImplementation(async () => { order.push('waitForPaint'); });
    await runEnterSet('p1', 'set-1', h.deps);
    expect(order).toEqual(['loadBrushTiles', 'waitForPaint', 'createSession']);
  });

  it('R31 a set of another project is refused before anything else is read', async () => {
    const h = harness({ store: { loadSet: vi.fn(async () => ({ ok: true as const, value: { ...SET, projectId: 'other' } })) } });
    const result = await runEnterSet('p1', 'set-1', h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed' } });
    expect(h.raw.store.readBlob).not.toHaveBeenCalled();
  });

  it('R31 a missing set is a storage error', async () => {
    const h = harness({ store: { loadSet: vi.fn(async () => ({ ok: false as const, error: { code: 'not-found' as const, message: 'no such set' } })) } });
    expect(await runEnterSet('p1', 'set-1', h.deps)).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'no such set' } });
  });

  it('R31 stored tiles that cannot be loaded stop the entry before the engine is called', async () => {
    const h = harness({ store: { loadBrushTiles: vi.fn(async () => ({ ok: false as const, error: { code: 'storage-unavailable' as const, message: 'No storage.' } })) } });
    expect(await runEnterSet('p1', 'set-1', h.deps)).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'No storage.' } });
    expect(h.raw.engine.createSession).not.toHaveBeenCalled();
  });

  it('R31 an engine failure is an engine error', async () => {
    const h = harness({ createSession: async () => ({ ok: false as const, error: { code: 'session-active' as const, message: 'Another projection session is still open; dispose it first.' } }) });
    expect(await runEnterSet('p1', 'set-1', h.deps)).toMatchObject({ ok: false, error: { category: 'engine', message: 'Another projection session is still open; dispose it first.' } });
  });

  it('R31 an engine call that throws is an error result, not a rejection', async () => {
    const h = harness({ createSession: async () => { throw new Error('boom'); } });
    expect(await runEnterSet('p1', 'set-1', h.deps)).toMatchObject({ ok: false, error: { category: 'engine', details: 'boom' } });
  });
});

describe('runEnterSet for a mask set (mask-mode R1, R9, R10)', () => {
  const PALETTE = [
    { label: 0 as const, hex: '#e6194b', name: 'red' },
    { label: 1 as const, hex: '#3cb44b', name: 'green' },
  ];
  const MASK_SET = {
    ...SET,
    kind: 'mask',
    maskPlan: { albedoPictureId: 'a', describeModelId: 'describer', userPrompt: '', components: [{ name: 'metal', description: 'd', location: 'l' }, { name: 'cloth', description: 'd', location: 'l' }], palette: PALETTE },
  } as unknown as SavedSetRecord;
  const PICTURE = { id: 'a', channel: 'albedo', blobKey: 'pictures/a.png', width: 64, height: 64, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } };
  const withPicture = { pictures: [PICTURE], slots: [{ materialIndex: 0, materialName: 'm', channel: 'albedo', pictureId: 'a' }] };
  const maskHarness = (project: { pictures: unknown[]; slots: unknown[] }, patch: Parameters<typeof harness>[0] = {}) => {
    const h = harness({ ...patch, store: { loadSet: vi.fn(async () => ({ ok: true as const, value: MASK_SET })), loadProject: vi.fn(async () => ({ ok: true as const, value: project })), ...patch.store } as never });
    (h.deps as { materials: unknown }).materials = [{ index: 0, name: 'm' }];
    return h;
  };
  const sessionArgs = (h: ReturnType<typeof harness>): unknown[] => h.raw.engine.createSession.mock.calls[0] as unknown[];

  it('mask-mode R10 the engine gets the set with its palette colours, in label order', async () => {
    const h = maskHarness(withPicture);
    await runEnterSet('p1', 'set-1', h.deps);
    expect(sessionArgs(h)[2]).toMatchObject({ kind: 'mask', palette: [{ hex: '#e6194b' }, { hex: '#3cb44b' }] });
    expect(sessionArgs(h)[4]).toEqual(TILES); // mask-mode R1: re-entering restores the stored brush tiles, as for an albedo set
  });

  it('mask-mode R9 the albedo picture in force on the materials goes to the engine as the underlay', async () => {
    const h = maskHarness(withPicture);
    await runEnterSet('p1', 'set-1', h.deps);
    expect(h.raw.store.readBlob).toHaveBeenCalledWith('p1', 'pictures/a.png');
    expect(sessionArgs(h)[6]).toEqual({ underlay: h.bitmap });
  });

  it('mask-mode R9 with no single albedo the set still opens, without an underlay and without reading a picture', async () => {
    const h = maskHarness({ pictures: [], slots: [] });
    const result = await runEnterSet('p1', 'set-1', h.deps);
    expect(result.ok).toBe(true);
    expect(h.raw.store.readBlob).not.toHaveBeenCalled();
    expect(sessionArgs(h)[6]).toBeUndefined();
  });

  it('mask-mode R9 an albedo file that is missing or unreadable opens the set without an underlay', async () => {
    const missing = maskHarness(withPicture, { store: { readBlob: vi.fn(async () => null) } as never });
    expect((await runEnterSet('p1', 'set-1', missing.deps)).ok).toBe(true);
    expect(sessionArgs(missing)[6]).toBeUndefined();
    const broken = maskHarness(withPicture, { decodeImage: async () => { throw new Error('bad png'); } });
    expect((await runEnterSet('p1', 'set-1', broken.deps)).ok).toBe(true);
    expect(sessionArgs(broken)[6]).toBeUndefined();
  });

  it('mask-mode R9 an engine that refuses the set leaves no picture open', async () => {
    const h = maskHarness(withPicture, { createSession: async () => ({ ok: false as const, error: { code: 'internal' as const, message: 'no' } }) });
    const result = await runEnterSet('p1', 'set-1', h.deps);
    expect(result.ok).toBe(false);
    expect(h.bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R9 an engine call that throws, or a wait that fails before it, leaves no picture open', async () => {
    const engineThrows = maskHarness(withPicture, { createSession: async () => { throw new Error('boom'); } });
    expect(await runEnterSet('p1', 'set-1', engineThrows.deps)).toMatchObject({ ok: false, error: { category: 'engine', details: 'boom' } });
    expect(engineThrows.bitmap.close).toHaveBeenCalledTimes(1);
    const waitThrows = maskHarness(withPicture);
    waitThrows.raw.waitForPaint.mockRejectedValue(new Error('gone'));
    expect(await runEnterSet('p1', 'set-1', waitThrows.deps)).toMatchObject({ ok: false, error: { category: 'engine', details: 'gone' } });
    expect(waitThrows.bitmap.close).toHaveBeenCalledTimes(1);
  });

  it('mask-mode R9 a set that opens keeps the picture open: the session owns it', async () => {
    const h = maskHarness(withPicture);
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(h.bitmap.close).not.toHaveBeenCalled();
  });

  it('mask-mode R9, viewport-layout R35 the underlay is read before the wait for a painted frame, and the engine runs after it', async () => {
    const order: string[] = [];
    const h = maskHarness(withPicture, {
      createSession: async () => { order.push('createSession'); return { ok: true as const, value: {} }; },
      decodeImage: async () => { order.push('decodeUnderlay'); return { close: vi.fn() }; },
    });
    h.raw.waitForPaint.mockImplementation(async () => { order.push('waitForPaint'); });
    await runEnterSet('p1', 'set-1', h.deps);
    expect(order).toEqual(['decodeUnderlay', 'waitForPaint', 'createSession']);
  });

  it('mask-mode R9 a project that cannot be read opens the set without an underlay', async () => {
    const h = maskHarness(withPicture, { store: { loadProject: vi.fn(async () => ({ ok: false as const, error: { code: 'storage-unavailable', message: 'x' } })) } as never });
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(sessionArgs(h)[6]).toBeUndefined();
  });

  it('mask-mode R1 an albedo set is opened exactly as before: no project read, no palette, no options', async () => {
    const h = harness();
    await runEnterSet('p1', 'set-1', h.deps);
    expect(sessionArgs(h)).toHaveLength(5);
    expect(sessionArgs(h)[2]).toBe(SET);
  });
});

describe('runEnterSet engine call and step order, by set kind (mode R31, mask-mode R9, R10)', () => {
  const PALETTE = [{ label: 0, hex: '#e6194b', name: 'red' }];
  const MASK_SET = { ...SET, kind: 'mask', maskPlan: { components: [], palette: PALETTE } } as unknown as SavedSetRecord;
  const PROJECT = { pictures: [{ id: 'a', channel: 'albedo', blobKey: 'pictures/a.png' }], slots: [{ materialIndex: 0, materialName: 'm', channel: 'albedo', pictureId: 'a' }] };
  const maskHarness = (set: SavedSetRecord = MASK_SET, project: unknown = PROJECT) => {
    const h = harness({ store: { loadSet: vi.fn(async () => ({ ok: true as const, value: set })), loadProject: vi.fn(async () => ({ ok: true as const, value: project })) } as never });
    Object.assign(h.deps, { materials: [{ index: 0, name: 'm' }] });
    return h;
  };
  const sessionArgs = (h: ReturnType<typeof harness>): unknown[] => h.raw.engine.createSession.mock.calls[0] as unknown[];

  it('mask-mode R9 a mask set is opened with seven arguments: empty progress hooks, then the underlay option, or undefined without one', async () => {
    const shown = maskHarness();
    await runEnterSet('p1', 'set-1', shown.deps);
    expect(sessionArgs(shown)).toHaveLength(7);
    expect(sessionArgs(shown)[5]).toEqual({});
    expect(sessionArgs(shown)[6]).toEqual({ underlay: shown.bitmap });
    const bare = maskHarness(MASK_SET, { pictures: [], slots: [] });
    await runEnterSet('p1', 'set-1', bare.deps);
    expect(sessionArgs(bare)).toHaveLength(7);
    expect(sessionArgs(bare)[5]).toEqual({});
    expect(sessionArgs(bare)[6]).toBeUndefined();
  });

  it('mask-mode R10 the engine gets the whole record with the plan palette, or an empty palette when there is no plan', async () => {
    const planned = maskHarness();
    await runEnterSet('p1', 'set-1', planned.deps);
    expect(sessionArgs(planned)[2]).toEqual({ ...MASK_SET, palette: PALETTE });
    const unplanned = { ...SET, kind: 'mask' } as SavedSetRecord;
    const h = maskHarness(unplanned);
    await runEnterSet('p1', 'set-1', h.deps);
    expect(sessionArgs(h)[2]).toEqual({ ...unplanned, palette: [] });
  });

  it('mode R31 mask-mode R9 an entry runs in order: set, tiles, underlay, painted frame, engine, then the existing labels', async () => {
    const order: string[] = [];
    const h = harness({
      store: {
        loadSet: vi.fn(async () => (order.push('loadSet'), { ok: true as const, value: MASK_SET })),
        loadBrushTiles: vi.fn(async () => (order.push('loadBrushTiles'), { ok: true as const, value: TILES })),
        loadProject: vi.fn(async () => (order.push('loadProject'), { ok: true as const, value: PROJECT })),
        readBlob: vi.fn(async () => (order.push('readUnderlay'), new Blob(['png']))),
      } as never,
      createSession: async () => (order.push('createSession'), { ok: true as const, value: { setExistingLabels: () => void order.push('setExistingLabels') } }),
    });
    h.raw.waitForPaint.mockImplementation(async () => void order.push('waitForPaint'));
    const readExistingLabels = async () => (order.push('readExistingLabels'), { labels: new Uint8Array(1), palette: [] });
    Object.assign(h.deps, { materials: [{ index: 0, name: 'm' }], readExistingLabels });
    expect((await runEnterSet('p1', 'set-1', h.deps)).ok).toBe(true);
    expect(order).toEqual(['loadSet', 'loadBrushTiles', 'loadProject', 'readUnderlay', 'waitForPaint', 'createSession', 'readExistingLabels', 'setExistingLabels']);
  });

  it('mode R31 a set of another project is refused before its brush tiles are read', async () => {
    const h = harness({ store: { loadSet: vi.fn(async () => ({ ok: true as const, value: { ...SET, projectId: 'other' } })) } });
    await runEnterSet('p1', 'set-1', h.deps);
    expect(h.raw.store.loadBrushTiles).not.toHaveBeenCalled();
    expect(h.raw.waitForPaint).not.toHaveBeenCalled();
  });

  it('mode R31 mask-mode R9 a store read that throws before the engine step rejects the entry: the set, the tiles, or the project for the underlay', async () => {
    const boom = async (): Promise<never> => { throw new Error('store gone'); };
    const noSet = harness({ store: { loadSet: vi.fn(boom) } });
    await expect(runEnterSet('p1', 'set-1', noSet.deps)).rejects.toThrow('store gone');
    const noTiles = harness({ store: { loadBrushTiles: vi.fn(boom) } });
    await expect(runEnterSet('p1', 'set-1', noTiles.deps)).rejects.toThrow('store gone');
    const noProject = maskHarness();
    Object.assign(noProject.raw.store, { loadProject: vi.fn(boom) });
    await expect(runEnterSet('p1', 'set-1', noProject.deps)).rejects.toThrow('store gone');
    expect(noProject.raw.engine.createSession).not.toHaveBeenCalled();
  });
});

import { BufferGeometry, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { runEnterSet, type EnterSetDeps } from '../../../src/app/host/enterSetFlow';
import type { BrushTileRecord, LoadedModel, SetImages } from '../../../src/projection/engine';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';
import { sampleNewSet } from '../../projects/store/storeFixtures';

const SET: SavedSetRecord = { ...sampleNewSet('set-1'), schemaVersion: 2, projectId: 'p1' };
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

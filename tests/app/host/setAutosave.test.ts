import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSetAutosave } from '../../../src/app/host/setAutosave';
import type { BrushTileRecord } from '../../../src/projection/engine';
import { storeFailure } from '../../../src/projects/storeError';

const OK = { ok: true as const, value: undefined };
const tile = (layerIndex: number, tx: number, ty: number): BrushTileRecord => ({ layerIndex, tx, ty, size: 64, halfFloats: new Uint16Array(64 * 64).fill(0x3000 + tx) });
const values = (first: number) => ({ v: [first, 0.5, 0.5, 0.5, 0.5, 0.5] });

function session(layerFirst: number, tiles: BrushTileRecord[] = [], maxAngleDeg?: number) {
  return { exportState: vi.fn(() => ({ ok: true as const, value: { layerValues: values(layerFirst), changedBrushTiles: tiles, ...(maxAngleDeg === undefined ? {} : { maxAngleDeg }) } })) };
}

function harness(patch: { saveLayerValues?: () => Promise<typeof OK | ReturnType<typeof storeFailure>>; saveBrushTiles?: () => Promise<typeof OK | ReturnType<typeof storeFailure>> } = {}) {
  const store = {
    saveLayerValues: vi.fn(patch.saveLayerValues ?? (async () => OK)),
    saveBrushTiles: vi.fn(patch.saveBrushTiles ?? (async () => OK)),
    saveMaxAngle: vi.fn<(setId: string, maxAngleDeg: number) => Promise<typeof OK | ReturnType<typeof storeFailure>>>(async () => OK),
  };
  const onFull = vi.fn();
  const autosave = createSetAutosave({ store: store as never, onFull });
  return { store, onFull, autosave };
}

describe('createSetAutosave (mode R30, R32)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('R30 edits within 1.5 s make one write with the latest layer values', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.1));
    h.autosave.noteEdited('set-1', session(0.2));
    h.autosave.noteEdited('set-1', session(0.3));
    expect(h.store.saveLayerValues).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.store.saveLayerValues.mock.calls).toEqual([['set-1', values(0.3)]]);
  });

  it('R30 only the tiles the engine reports as changed are written, in one call per set', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.5, [tile(0, 1, 2), tile(1, 3, 4)]));
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.store.saveBrushTiles).toHaveBeenCalledTimes(1);
    const [setId, written] = h.store.saveBrushTiles.mock.calls[0] as unknown as [string, BrushTileRecord[]];
    expect(setId).toBe('set-1');
    expect(written.map((entry) => [entry.layerIndex, entry.tx, entry.ty])).toEqual([[0, 1, 2], [1, 3, 4]]);
  });

  it('R30 an edit that changes nothing is not written again after the first write', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.5));
    await vi.advanceTimersByTimeAsync(1500);
    h.autosave.noteEdited('set-1', session(0.5));
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.store.saveLayerValues).toHaveBeenCalledTimes(1);
  });

  it('engine R55 a changed max angle is written once, with the latest angle of the edits within 1.5 s', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.5, [], 70));
    h.autosave.noteEdited('set-1', session(0.5, [], 45));
    expect(h.store.saveMaxAngle).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.store.saveMaxAngle.mock.calls).toEqual([['set-1', 45]]);
  });

  it('engine R55 an edit that reports no angle change never touches the stored angle', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.5));
    await h.autosave.flush();
    expect(h.store.saveMaxAngle).not.toHaveBeenCalled();
  });

  it('engine R55 a failed angle write stays queued and the next flush writes it; a full disk calls onFull', async () => {
    const h = harness();
    h.store.saveMaxAngle.mockImplementationOnce(async () => storeFailure('quota-exceeded', 'no space'));
    h.autosave.noteEdited('set-1', session(0.5, [], 30));
    expect(await h.autosave.flush()).toMatchObject({ ok: false, error: { code: 'quota-exceeded' } });
    expect(h.onFull).toHaveBeenCalledTimes(1);
    expect(await h.autosave.flush()).toEqual(OK);
    expect(h.store.saveMaxAngle).toHaveBeenLastCalledWith('set-1', 30);
  });

  it('R30 flush writes at once what is waiting', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.4, [tile(0, 0, 0)]));
    expect(await h.autosave.flush()).toEqual(OK);
    expect(h.store.saveLayerValues).toHaveBeenCalledTimes(1);
    expect(h.store.saveBrushTiles).toHaveBeenCalledTimes(1);
  });

  it('R30 a failed exportState is returned, queues nothing and writes nothing', async () => {
    const h = harness();
    const broken = { exportState: vi.fn(() => ({ ok: false as const, error: { code: 'aborted' as const, message: 'disposed' } })) };
    expect(h.autosave.noteEdited('set-1', broken)).toMatchObject({ ok: false, error: { message: 'disposed' } });
    expect(await h.autosave.flush()).toEqual(OK);
    expect(h.store.saveLayerValues).not.toHaveBeenCalled();
  });

  it.each(['quota-exceeded', 'storage-unavailable'] as const)('R30 a %s failure calls onFull and returns the error', async (code) => {
    const h = harness({ saveLayerValues: async () => storeFailure(code, 'no space') });
    h.autosave.noteEdited('set-1', session(0.4));
    const flushed = await h.autosave.flush();
    expect(flushed).toMatchObject({ ok: false, error: { code } });
    expect(h.onFull).toHaveBeenCalledTimes(1);
  });

  it('R30 another store failure does not call onFull', async () => {
    const h = harness({ saveLayerValues: async () => storeFailure('not-found', 'gone') });
    h.autosave.noteEdited('set-1', session(0.4));
    await h.autosave.flush();
    expect(h.onFull).not.toHaveBeenCalled();
  });

  it('R32 a failed write stays queued: the next flush writes it, tiles included', async () => {
    let failing = true;
    const h = harness({ saveBrushTiles: async () => (failing ? storeFailure('quota-exceeded', 'no space') : OK) });
    h.autosave.noteEdited('set-1', session(0.4, [tile(0, 5, 5)]));
    expect(await h.autosave.flush()).toMatchObject({ ok: false });
    failing = false;
    expect(await h.autosave.flush()).toEqual(OK);
    const lastCall = h.store.saveBrushTiles.mock.calls.at(-1) as unknown as [string, BrushTileRecord[]];
    expect(lastCall[1].map((entry) => entry.tx)).toEqual([5]);
  });

  it('R32 after dispose nothing more is written', async () => {
    const h = harness();
    h.autosave.noteEdited('set-1', session(0.4));
    await h.autosave.flush();
    h.autosave.dispose();
    h.autosave.noteEdited('set-1', session(0.9));
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.store.saveLayerValues).toHaveBeenCalledTimes(1);
  });
});

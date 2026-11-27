import { describe, expect, it, vi } from 'vitest';
import { runLeaveSet, type LeaveContext } from '../../../src/app/host/leaveSetFlow';
import { paletteFor } from '../../../src/materialMasks';
import type { BakeResult } from '../../../src/projection/engine';
import { sampleNewMaskSet } from '../../projects/store/storeFixtures';

const OK = { ok: true as const, value: undefined };
const SET = { ...sampleNewMaskSet('set-1'), schemaVersion: 3, projectId: 'p1' };
const PALETTE = paletteFor(SET.maskPlan!.components.length);

function bakeOf(size: number, labelAt: (x: number, y: number) => number): BakeResult {
  const pixels = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const hex = PALETTE[labelAt(x, y)]!.hex;
      pixels.set([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255], (y * size + x) * 4);
    }
  }
  return { pixels, sizePx: size, touched: new Uint8Array(size * size).fill(1), fillStats: {} as BakeResult['fillStats'] };
}

function harness(patch: { bake?: () => Promise<unknown>; markSetBaked?: () => Promise<unknown>; noMasks?: boolean } = {}) {
  const order: string[] = [];
  const session = { dispose: vi.fn(() => void order.push('dispose')), getSnapshot: vi.fn() };
  const autosave = { noteEdited: vi.fn(() => (order.push('note'), OK)), flush: vi.fn(async () => (order.push('flush'), OK)), dispose: vi.fn(() => void order.push('autosave-dispose')) };
  const masks = { bake: vi.fn(patch.bake ?? (async () => (order.push('replace'), { ok: true as const, value: undefined }))) };
  const deps = {
    store: {
      saveBake: vi.fn(async () => ({ ok: true as const, value: { id: 'pic-1' } })),
      applyPicture: vi.fn(async () => OK),
      markSetBaked: vi.fn(patch.markSetBaked ?? (async () => (order.push('markSetBaked'), OK))),
    },
    encodePng: vi.fn(async () => new Blob(['png'])),
    materials: [{ index: 0, name: 'Body' }],
    readStartMaps: vi.fn(async (size: number) => ({ rough: { width: size, height: size, channels: 1 as const, data: new Uint8Array(size * size) }, metal: { width: size, height: size, channels: 1 as const, data: new Uint8Array(size * size) } })),
    ...(patch.noMasks === true ? {} : { masks }),
  };
  const bake = bakeOf(8, (x) => (x < 4 ? 0 : 1));
  const context = { set: SET, session, autosave, bake } as unknown as LeaveContext;
  return { order, session, autosave, masks, deps, context, bake };
}

describe('runLeaveSet Bake masks (mask-mode R11-R16)', () => {
  it('mask-mode R11 gives the masks controller the labels of the bake, the set\'s plan and the bake size, and makes no albedo picture', async () => {
    const h = harness();
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toEqual({ ok: true });
    expect(h.masks.bake).toHaveBeenCalledTimes(1);
    const call = (h.masks.bake.mock.calls as unknown[][])[0]![0] as { setLabels: Uint8Array; size: number; plan: unknown; setId: string };
    expect(call).toMatchObject({ size: 8, setId: 'set-1', plan: SET.maskPlan });
    expect([...call.setLabels.slice(0, 8)]).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    expect(h.deps.readStartMaps).toHaveBeenCalledWith(8);
    expect(h.deps.store.saveBake).not.toHaveBeenCalled();
    expect(h.deps.store.applyPicture).not.toHaveBeenCalled();
    expect(h.deps.encodePng).not.toHaveBeenCalled();
  });

  it('mask-mode R16 marks the set baked, then closes the projection after the masks were stored', async () => {
    const h = harness();
    await runLeaveSet('bake', h.context, h.deps as never);
    expect(h.deps.store.markSetBaked).toHaveBeenCalledWith('set-1', 8);
    expect(h.order).toEqual(['note', 'flush', 'replace', 'markSetBaked', 'dispose', 'autosave-dispose']);
  });

  it('mask-mode R13 masks that cannot be stored fail the bake and leave the projection open to retry', async () => {
    const h = harness({ bake: async () => ({ ok: false, error: 'The masks could not be saved.' }) });
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toMatchObject({ ok: false, error: { retryable: true, message: 'The masks could not be saved.' } });
    expect(h.session.dispose).not.toHaveBeenCalled();
    expect(h.deps.store.markSetBaked).not.toHaveBeenCalled();
  });

  it('mask-mode R16 a set that cannot be marked baked is a notice, not a failure: the masks are stored and the projection closes', async () => {
    const h = harness({ markSetBaked: async () => ({ ok: false, error: { code: 'storage-unavailable', message: 'x' } }) });
    const outcome = await runLeaveSet('bake', h.context, h.deps as never);
    expect(outcome.ok).toBe(true);
    expect(h.session.dispose).toHaveBeenCalled();
  });

  it('mask-mode R14 a notice from the controller (the pictures were not applied) is passed on', async () => {
    const h = harness({ bake: async () => ({ ok: true, value: undefined, notice: 'The masks were saved but could not be applied. Apply them from the Materials tab.' }) });
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toEqual({ ok: true, notice: 'The masks were saved but could not be applied. Apply them from the Materials tab.' });
  });

  it('mask-mode R24 Exit without Bake leaves the masks record alone', async () => {
    const h = harness();
    expect(await runLeaveSet('exit', h.context, h.deps as never)).toEqual({ ok: true });
    expect(h.masks.bake).not.toHaveBeenCalled();
    expect(h.deps.store.markSetBaked).not.toHaveBeenCalled();
  });

  it('mode R32 a mask Bake whose edits cannot be saved first merges no masks and leaves the projection open', async () => {
    const h = harness();
    h.autosave.flush.mockResolvedValue({ ok: false, error: { code: 'quota-exceeded', message: 'The disk is full.' } } as never);
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toMatchObject({ ok: false, error: { category: 'storage-failed' } });
    expect(h.masks.bake).not.toHaveBeenCalled();
    expect(h.session.dispose).not.toHaveBeenCalled();
  });

  it('mask-mode R13 a refused mask bake disposes neither the session nor the saver', async () => {
    const h = harness({ bake: async () => ({ ok: false, error: 'The masks could not be saved.' }) });
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toMatchObject({ ok: false });
    expect(h.session.dispose).not.toHaveBeenCalled();
    expect(h.autosave.dispose).not.toHaveBeenCalled();
  });

  it('mask-mode R11 a mask set with no masks controller cannot bake', async () => {
    const h = harness({ noMasks: true });
    const outcome = await runLeaveSet('bake', h.context, h.deps as never);
    expect(outcome.ok).toBe(false);
    expect(h.session.dispose).not.toHaveBeenCalled();
  });
});

import { describe, expect, it, vi } from 'vitest';
import { runLeaveSet, type LeaveContext } from '../../../src/app/host/leaveSetFlow';
import { NONE_LABEL, paletteFor } from '../../../src/materialMasks';
import type { BakeResult } from '../../../src/projection/engine';
import { sampleNewMaskSet } from '../../projects/store/storeFixtures';

const OK = { ok: true as const, value: undefined };
const SET = { ...sampleNewMaskSet('set-1'), schemaVersion: 3, projectId: 'p1' };
const PALETTE = paletteFor(SET.maskPlan!.components.length);
const SIZE = 8;
const START = { rough: { width: SIZE, height: SIZE, channels: 1 as const, data: new Uint8Array(SIZE * SIZE).fill(77) }, metal: { width: SIZE, height: SIZE, channels: 1 as const, data: new Uint8Array(SIZE * SIZE).fill(33) } };

function bakeOf(touchedAt: (x: number, y: number) => boolean): BakeResult {
  const pixels = new Uint8ClampedArray(SIZE * SIZE * 4);
  const touched = new Uint8Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y += 1) {
    for (let x = 0; x < SIZE; x += 1) {
      const hex = PALETTE[x < 4 ? 0 : 1]!.hex;
      pixels.set([parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), 255], (y * SIZE + x) * 4);
      touched[y * SIZE + x] = touchedAt(x, y) ? 1 : 0;
    }
  }
  return { pixels, sizePx: SIZE, touched, fillStats: {} as BakeResult['fillStats'] };
}

function harness(touchedAt: (x: number, y: number) => boolean = () => true, patch: { hiddenTexels?: Uint8Array | null; bakeResult?: { ok: false; error: string } } = {}) {
  const order: string[] = [];
  const session = { dispose: vi.fn(() => void order.push('dispose')), getSnapshot: vi.fn() };
  const autosave = { noteEdited: vi.fn(() => (order.push('note'), OK)), flush: vi.fn(async () => (order.push('flush'), OK)), dispose: vi.fn(() => void order.push('autosave-dispose')) };
  const masks = { bake: vi.fn(async () => (order.push('bake'), patch.bakeResult ?? OK)) };
  const deps = {
    store: { saveBake: vi.fn(async () => ({ ok: true as const, value: { id: 'pic-1' } })), applyPicture: vi.fn(async () => OK), markSetBaked: vi.fn(async () => (order.push('markSetBaked'), OK)) },
    encodePng: vi.fn(async () => new Blob(['png'])),
    materials: [{ index: 0, name: 'Body' }],
    masks,
    readStartMaps: vi.fn(async () => START),
  };
  const context = { set: SET, session, autosave, bake: bakeOf(touchedAt), hiddenTexels: patch.hiddenTexels ?? null } as unknown as LeaveContext;
  return { order, masks, deps, context };
}

describe('runLeaveSet Bake masks merges (mask-mode R11, R13, R14)', () => {
  it('mask-mode R11 hands the masks controller the set labels (touched texels only, 255 elsewhere), the hidden mask, the start maps, the size, the plan and the set id', async () => {
    const h = harness((x) => x < 6);
    expect(await runLeaveSet('bake', h.context, h.deps as never)).toEqual({ ok: true });
    const call = (h.masks.bake.mock.calls as unknown[][])[0]![0] as { setLabels: Uint8Array; hiddenTexels: Uint8Array | null; startMaps: unknown; size: number; plan: unknown; setId: string };
    expect(call).toMatchObject({ size: SIZE, setId: 'set-1', plan: SET.maskPlan, hiddenTexels: null, startMaps: START });
    expect([...call.setLabels.slice(0, 8)]).toEqual([0, 0, 0, 0, 1, 1, NONE_LABEL, NONE_LABEL]);
  });

  it('mask-mode R11 passes the hidden-texel mask through and reads the start maps at the bake size', async () => {
    const hidden = new Uint8Array(SIZE * SIZE);
    hidden[3] = 1;
    const h = harness(() => true, { hiddenTexels: hidden });
    await runLeaveSet('bake', h.context, h.deps as never);
    const call = (h.masks.bake.mock.calls as unknown[][])[0]![0] as { hiddenTexels: Uint8Array };
    expect(call.hiddenTexels).toBe(hidden);
    expect(h.deps.readStartMaps).toHaveBeenCalledWith(SIZE);
  });

  it('mask-mode R13 a refused merge (more than 32 materials) keeps the projection open: no baked marker, no dispose, the message is returned', async () => {
    const h = harness(() => true, { bakeResult: { ok: false, error: 'Too many materials: 30 + 10 is more than 32. Turn on Replace current masks.' } });
    const result = await runLeaveSet('bake', h.context, h.deps as never);
    expect(result).toMatchObject({ ok: false, error: { message: 'Too many materials: 30 + 10 is more than 32. Turn on Replace current masks.' } });
    expect(h.deps.store.markSetBaked).not.toHaveBeenCalled();
    expect(h.order).not.toContain('dispose');
  });

  it('mask-mode R16 after a merge the set is marked baked and the projection closes after the masks were stored', async () => {
    const h = harness();
    await runLeaveSet('bake', h.context, h.deps as never);
    expect(h.order).toEqual(['note', 'flush', 'bake', 'markSetBaked', 'dispose', 'autosave-dispose']);
  });
});

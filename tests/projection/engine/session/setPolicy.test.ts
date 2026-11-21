import { describe, expect, it } from 'vitest';
import { LayerWeightState } from '../../../../src/projection/engine/session/layerWeightState';
import { SET_KIND_POLICY, stampOpFor } from '../../../../src/projection/engine/session/setPolicy';
import { createEmptyOverlapTable } from '../../../../src/projection/engine/weights/overlapTable';
import { LAYER_COUNT } from '../../../../src/projection/engine/weights/layerValues';

const neutral = () => ({ v: new Array<number>(LAYER_COUNT).fill(0.5) });

describe('the set kind policy table', () => {
  it('mask-mode R2 an albedo set keeps today\'s behaviour: soft blend, smooth upload, averaged fill, six active layers, no underlay', () => {
    expect(SET_KIND_POLICY.albedo).toEqual({ blend: 'soft', upload: 'smooth', fill: 'average', maxActiveLayers: 6, underlay: false });
  });

  it('mask-mode R3 a mask set blends hard, snaps colours to the palette, picks instead of averaging, allows one active layer and has an underlay', () => {
    expect(SET_KIND_POLICY.mask).toEqual({ blend: 'hard', upload: 'palette-snap', fill: 'pick', maxActiveLayers: 1, underlay: true });
  });
});

describe('LayerWeightState with one active layer allowed (mask-mode R2)', () => {
  it('mask-mode R2 activating a layer deactivates the others', () => {
    const state = new LayerWeightState(neutral(), undefined, 1);
    state.setActive(1, true);
    state.setActive(4, true);
    expect(state.active).toEqual([false, false, false, false, true, false]);
  });

  it('mask-mode R2 turning off the only active layer is ignored, so one layer stays active', () => {
    const state = new LayerWeightState(neutral(), undefined, 1);
    state.setActive(2, true);
    state.setActive(2, false);
    expect(state.active[2]).toBe(true);
  });

  it('mask-mode R2 a disabled layer cannot take the active place from the current one', () => {
    const enabled = [true, true, false, true, true, true];
    const state = new LayerWeightState(neutral(), enabled, 1);
    state.setActive(0, true);
    state.setActive(2, true);
    expect(state.active).toEqual([true, false, false, false, false, false]);
  });

  it('mask-mode R2 an albedo state (six allowed) still lets any number of layers be active and be switched off', () => {
    const state = new LayerWeightState(neutral());
    state.setActive(0, true);
    state.setActive(3, true);
    state.setActive(0, false);
    expect(state.active).toEqual([false, false, false, true, false, false]);
    expect(state.maxActiveLayers).toBe(6);
  });
});

describe('LayerWeightState drags with one active layer allowed (mask-mode R6)', () => {
  const overlap = createEmptyOverlapTable();

  it('mask-mode R6 an Add/Remove drag claims at 0.95 and holds the other layers below it', () => {
    const state = new LayerWeightState({ v: [0.9, 0.97, 0.5, 0.5, 0.5, 0.5] }, undefined, 1);
    state.setActive(0, true);
    state.applyDrag({ op: 'add-remove', amount: 0.3 }, overlap);
    expect(state.values.v[0]).toBeGreaterThanOrEqual(0.95);
    expect(state.values.v[1]).toBeLessThan(0.95);
  });

  it('mask-mode R6 an Equalize drag is unreachable: it changes nothing', () => {
    const state = new LayerWeightState(neutral(), undefined, 1);
    state.setActive(0, true);
    state.applyDrag({ op: 'equalize', amount: 0.8 }, overlap);
    state.applyDrag({ op: 'equalize', amount: -0.8 }, overlap);
    expect(state.values.v).toEqual(neutral().v);
  });

  it('mask-mode R6 an albedo set keeps the exclusive ramp hold (no claim step)', () => {
    const state = new LayerWeightState({ v: [0.9, 0.97, 0.5, 0.5, 0.5, 0.5] });
    state.setActive(0, true);
    state.applyDrag({ op: 'add-remove', amount: 0.3 }, overlap);
    expect(state.values.v[1]).toBeLessThan(0.97); // held by the colour rule's exclusiveness, not left at 0.97
  });
});

describe('the brush operation a policy stamps (mask-mode R5)', () => {
  it('mask-mode R5 a hard blend turns Add into claim and Restore into restoreAll', () => {
    expect(stampOpFor(SET_KIND_POLICY.mask, 'add')).toBe('claim');
    expect(stampOpFor(SET_KIND_POLICY.mask, 'restore')).toBe('restoreAll');
  });

  it('mask-mode R1 a soft blend stamps every operation as it was named', () => {
    for (const op of ['add', 'remove', 'equalize', 'restore'] as const) expect(stampOpFor(SET_KIND_POLICY.albedo, op)).toBe(op);
  });
});

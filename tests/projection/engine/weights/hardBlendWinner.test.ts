import { describe, expect, it } from 'vitest';
import { selectWinner, type WinnerCandidate } from '../../../../src/projection/engine/weights/hardBlendWinner';

const base: WinnerCandidate = { sees: true, value: 0.5, gain: 1, edgeWeight: 0.5, edgeMultiplier: 1 };
const layer = (patch: Partial<WinnerCandidate> = {}): WinnerCandidate => ({ ...base, ...patch });
const unseen = layer({ sees: false });

describe('selectWinner', () => {
  it('mask-mode R3 the layer with the larger weight wins among layers that compete', () => {
    expect(selectWinner([layer({ edgeWeight: 0.3 }), layer({ edgeWeight: 0.6 }), unseen])).toBe(1);
  });

  it('mask-mode R3 a claiming layer beats a non-claiming one with a larger weight', () => {
    expect(selectWinner([layer({ edgeWeight: 0.9 }), layer({ gain: 2, edgeWeight: 0.01 })])).toBe(1);
    expect(selectWinner([layer({ edgeWeight: 0.9 }), layer({ value: 0.95, edgeWeight: 0.01 })])).toBe(1);
  });

  it('mask-mode R3 a dead layer is out even at value 0.95', () => {
    expect(selectWinner([layer({ gain: 0, value: 1 }), layer({ edgeWeight: 0.01 })])).toBe(1);
    expect(selectWinner([layer({ gain: 0, value: 1 }), unseen])).toBeNull();
  });

  it('mask-mode R3 two claiming layers are decided by weight', () => {
    const a = layer({ gain: 2, edgeWeight: 0.2 });
    const b = layer({ value: 1, gain: 2, edgeWeight: 0.7 });
    expect(selectWinner([a, b])).toBe(1);
    expect(selectWinner([b, a])).toBe(0);
  });

  it('mask-mode R3 a claim needs edge weight above 0.001, so a sliver competes as an ordinary layer', () => {
    const sliver = layer({ gain: 2, edgeWeight: 0.001 });
    expect(selectWinner([layer({ edgeWeight: 0.4 }), sliver])).toBe(0);
    expect(selectWinner([layer({ edgeWeight: 0.4 }), layer({ gain: 2, edgeWeight: 0.0011 })])).toBe(1);
  });

  it('mask-mode R3 a layer that does not see the texel (weak visibility or a none pixel) is out', () => {
    expect(selectWinner([unseen, layer({ edgeWeight: 0.02 })])).toBe(1);
  });

  it('mask-mode R3 a tie goes to the lower layer index', () => {
    expect(selectWinner([unseen, layer(), layer(), layer()])).toBe(1);
    expect(selectWinner([layer({ gain: 2 }), layer({ gain: 2 })])).toBe(0);
  });

  it('mask-mode R3 no layer qualifying leaves the texel uncovered', () => {
    expect(selectWinner([unseen, unseen, layer({ gain: 0 })])).toBeNull();
    expect(selectWinner([])).toBeNull();
  });

  it('mask-mode R4 with every value 0.5 and every gain 1 the more face-on layer wins', () => {
    expect(selectWinner([layer({ edgeWeight: 0.25 }), layer({ edgeWeight: 0.81 })])).toBe(1);
  });
});

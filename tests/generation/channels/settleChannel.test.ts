import { describe, expect, it } from 'vitest';
import { isChannelAvailable, settleChannel, type ChannelScene } from '../../../src/generation/channels/settleChannel';

const covered: ChannelScene = { hasModel: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true };
const bare: ChannelScene = { hasModel: true, albedoInForce: { kind: 'none' }, sourceIsSquare: null };

describe('settleChannel (normal-map R2, R3)', () => {
  it('normal-map R2 a generated channel needs one albedo on the model', () => {
    expect(isChannelAvailable('normal', covered)).toBe(true);
    expect(isChannelAvailable('normal', bare)).toBe(false);
    expect(isChannelAvailable('normal', { ...covered, albedoInForce: null })).toBe(false);
  });

  it('normal-map R3 a chosen channel that became unavailable reads as Albedo', () => {
    expect(settleChannel('normal', bare)).toBe('albedo');
    expect(settleChannel('normal', covered)).toBe('normal');
  });

  it('normal-map R3 a choice stays with no model, or before the materials are listed', () => {
    expect(settleChannel('metal-rough', { ...bare, hasModel: false })).toBe('metal-rough');
    expect(settleChannel('metal-rough', { ...bare, albedoInForce: null })).toBe('metal-rough');
  });
});

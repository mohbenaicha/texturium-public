import { describe, expect, it } from 'vitest';
import { pickRunKindId } from '../../../src/generation/channels/pickRunKindId';

describe('pickRunKindId (generate R19, custom R13, normal-map R7, mask-generation R21)', () => {
  it.each([
    ['albedo', 'standard', 'albedo'],
    ['albedo', 'custom', 'albedo-custom'],
    ['metal-rough', 'standard', 'masks'],
    ['metal-rough', 'custom', 'masks-custom'],
    ['normal', 'standard', 'normal'],
    ['normal', 'custom', 'normal'],
  ] as const)('generate R19 channel %s in %s mode is the %s run', (channel, mode, expected) => {
    expect(pickRunKindId({ channel, mode })).toBe(expected);
  });
});

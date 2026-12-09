import { describe, expect, it } from 'vitest';
import { SET_KIND_WORDING } from '../../../src/projection/mode/setKindWording';

describe('SET_KIND_WORDING (mask-mode R1, R7, mode R39, R40)', () => {
  it('mask-mode R1 R7 only the mask kind has a badge and a mask opacity slider, and the two Bake labels differ', () => {
    expect([SET_KIND_WORDING.albedo.badge, SET_KIND_WORDING.albedo.hasMaskOpacity, SET_KIND_WORDING.albedo.bakeLabel]).toEqual([null, false, 'Bake']);
    expect([SET_KIND_WORDING.mask.badge, SET_KIND_WORDING.mask.hasMaskOpacity, SET_KIND_WORDING.mask.bakeLabel]).toEqual(['Mask', true, 'Bake masks']);
  });

  it('mode R39 R40 every hint and label of a kind differs from the other kind\'s', () => {
    for (const words of ['fillGapsHint', 'existingLabel', 'existingShownHint', 'existingMissingHint'] as const) {
      expect(SET_KIND_WORDING.albedo[words]).not.toBe(SET_KIND_WORDING.mask[words]);
    }
  });
});

import type { SetKind } from '../engine';

// The toolbar's words for each set kind (mask-mode R1, R7, mode R39, R40). What a kind allows is in modeAvailability; how it behaves is engine policy.
export interface SetKindWording {
  badge: string | null;
  bakeLabel: string;
  fillGapsHint: string;
  hasMaskOpacity: boolean;
  existingLabel: string;
  existingShownHint: string;
  existingMissingHint: string;
}

export const SET_KIND_WORDING: Readonly<Record<SetKind, SetKindWording>> = {
  albedo: {
    badge: null,
    bakeLabel: 'Bake',
    fillGapsHint: 'Fills visible areas no camera reaches from the surface around them. Off keeps the existing texture there.',
    hasMaskOpacity: false,
    existingLabel: 'Existing texture',
    existingShownHint: 'Shows the current texture where no camera reaches. The bake is not affected.',
    existingMissingHint: 'There is no existing texture.',
  },
  mask: {
    badge: 'Mask',
    bakeLabel: 'Bake masks',
    fillGapsHint: 'Extends the current masks to all metal-roughness map areas that are visible but not covered by a mask.',
    hasMaskOpacity: true,
    existingLabel: 'Existing masks',
    existingShownHint: 'Shows the current masks where no camera reaches. The bake is not affected.',
    existingMissingHint: 'There are no masks yet.',
  },
};

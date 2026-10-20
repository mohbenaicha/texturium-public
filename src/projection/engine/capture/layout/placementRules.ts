import type { PlacementRule } from './layoutTypes';

// Leftovers are at most the atlas side (4096), so this keeps y above x.
const SCORE_SCALE = 1e6;

// Ties are not broken here: the packer takes the smaller y, then the smaller x (R49).
const bestShortSide: PlacementRule = {
  name: 'best-short-side',
  score: (slot, item) => Math.min(slot.w - item.w, slot.h - item.h),
};

const bestLongSide: PlacementRule = {
  name: 'best-long-side',
  score: (slot, item) => Math.max(slot.w - item.w, slot.h - item.h),
};

const smallestFreeSlot: PlacementRule = { name: 'smallest-free-slot', score: (slot) => slot.w * slot.h };

const lowestLeftmost: PlacementRule = { name: 'lowest-leftmost', score: (slot) => slot.y * SCORE_SCALE + slot.x };

// R49: the order is part of the contract (the first rule that lets all tiles fit wins).
export const PLACEMENT_RULES: readonly PlacementRule[] = [bestShortSide, bestLongSide, smallestFreeSlot, lowestLeftmost];

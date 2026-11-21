import { fromDragCoordinate, toDragCoordinate } from './layerDrag';
import { CLAIM_VALUE } from './hardBlendWinner';
import type { LayerValues } from './layerValues';

// A layer that claims every texel it sees (mask-mode R6) is the only one allowed to: the others are held just below the claim value.
export const CLAIM_HOLD_VALUE = CLAIM_VALUE - 0.01;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

// mask-mode R6: the Add/Remove layer drag of a mask set. The active layer moves through the same stretched coordinate as colour
// (engine R41); below CLAIM_VALUE it only grows its edge multiplier, so the area it wins moves outward and never shrinks, and from
// CLAIM_VALUE on it claims every texel it sees (the step the colour rule's exclusive ramp is replaced by). While an active layer
// claims, every other layer is held below CLAIM_VALUE (engine R41's hold, with the step instead of the ramp), so two layers never
// claim at once. A layer that falls back below the claim value does not lift the hold of the others (undo does that).
export function addToActiveLayersForClaim(values: LayerValues, active: boolean[], amount: number): LayerValues {
  const raised = values.v.map((value, i) => (active[i] ? clamp01(fromDragCoordinate(toDragCoordinate(value) + amount)) : value));
  const claiming = raised.some((value, i) => active[i] && value >= CLAIM_VALUE);
  if (!claiming) return { v: raised };
  return { v: raised.map((value, i) => (active[i] ? value : Math.min(value, CLAIM_HOLD_VALUE))) };
}

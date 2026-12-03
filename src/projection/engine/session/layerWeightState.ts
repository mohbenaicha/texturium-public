import { addToActiveLayersForClaim } from '../weights/claimDrag';
import { addToActiveLayers, equalizeActiveLayers, restoreActiveLayers } from '../weights/layerDrag';
import { clampLayerValues, LAYER_COUNT, resetAllLayerValues, resetLayerValue, roundLayerValues, type LayerValues } from '../weights/layerValues';
import { addDragStep, moveLevel, NO_DRAG_STEPS } from '../weights/levelRule';
import type { OverlapTable } from '../weights/overlapTable';

export interface LayerDrag {
  op: 'add-remove' | 'equalize';
  amount: number; // -1 to 1, positive = right
}

// The active flags and the value of each core layer of one session: the only writer of both. Arrays and records are replaced, never
// changed in place, so a snapshot that holds one stays as it was.
// A layer whose camera has no image (custom R22) is disabled: it can never be active, so no drag or stamp reaches it.
export class LayerWeightState {
  private current: LayerValues;
  private flags: boolean[] = new Array<boolean>(LAYER_COUNT).fill(false);
  readonly enabled: boolean[];

  readonly maxActiveLayers: number;

  private readonly level: boolean;

  // `level`: an albedo set whose overlaps are taken over spot by spot (R60-R65), not by holding other layers' values down.
  constructor(initial: LayerValues, enabled: boolean[] = new Array<boolean>(LAYER_COUNT).fill(true), maxActiveLayers: number = LAYER_COUNT, level = false) {
    this.current = clampLayerValues(initial);
    this.enabled = enabled;
    this.maxActiveLayers = maxActiveLayers;
    this.level = level;
  }

  isEnabled(layer: number): boolean {
    return this.enabled[layer] === true;
  }

  get values(): LayerValues {
    return this.current;
  }

  get active(): boolean[] { // the consumers (stamps, snapshots) take plain arrays; nothing changes it in place
    return this.flags;
  }

  hasLayer(layer: number): boolean {
    return Number.isInteger(layer) && layer >= 0 && layer < LAYER_COUNT;
  }

  // With one layer allowed (a mask set), activating a layer deactivates the others, and the only active layer cannot be switched off (mask-mode R2).
  setActive(layer: number, active: boolean): void {
    if (this.maxActiveLayers === 1) {
      if (active && this.isEnabled(layer)) this.flags = this.flags.map((_, i) => i === layer);
      return;
    }
    this.flags =this.flags.map((value, i) => (i === layer ? active && this.isEnabled(i) : value));
  }

  // R25: add or remove weight on the active layers, or equalize them (a positive amount) or restore them (a negative one).
  // With fewer than two layers that have an image there is nothing to share, so a drag does nothing (custom R22).
  // Returns the amount applied (clamped), or undefined when the drag did nothing.
  applyDrag(drag: LayerDrag, overlap: OverlapTable): number | undefined {
    if (this.enabled.filter(Boolean).length < 2) return undefined;
    const amount = Math.min(1, Math.max(-1, Number.isFinite(drag.amount) ? drag.amount : 0));
    if (this.maxActiveLayers === 1) { // a mask set: the claim step instead of the exclusive ramp, and no equalize (mask-mode R6)
      if (drag.op !== 'add-remove') return undefined;
      this.current = addToActiveLayersForClaim(this.current, this.flags, amount);
    } else if (drag.op === 'add-remove') {
      this.current = this.level ? this.moveActive(amount) : addToActiveLayers(this.current, this.flags, amount);
    } else this.current = amount >= 0 ? equalizeActiveLayers(this.current, this.flags, amount, overlap) : restoreActiveLayers(this.current, this.flags, amount);
    return amount;
  }

  // R63: the active values move along the drag scale; no other value changes.
  private moveActive(amount: number): LayerValues {
    const step = addDragStep(NO_DRAG_STEPS, amount);
    return { v: this.current.v.map((value, i) => (this.flags[i] ? moveLevel(value, step) : value)) };
  }

  resetLayer(layer: number): void {
    this.current = resetLayerValue(this.current, layer);
  }

  resetAll(): void {
    this.current = resetAllLayerValues();
  }

  // R28: the stored precision, applied when a stroke ends.
  round(): void {
    this.current = roundLayerValues(this.current);
  }

  // The values an undo or redo step brings back.
  restore(values: LayerValues): void {
    this.current = values;
  }
}

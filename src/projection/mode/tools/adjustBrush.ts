import type { StoreApi } from 'zustand';
import type { DragEvent } from '../input/recogniseDrag';
import { MODE_AVAILABILITY } from '../modeAvailability';
import type { ModeState } from '../modeStore';

// How far one pixel of drag moves each setting; tuned in the app, not fixed by the spec (mode tasks, risks).
export const SIZE_PER_PX = 1;
export const STRENGTH_PER_PX = 0.5;
export const SOFTNESS_PER_PX = 1 / 200;

const MIN_SIZE_PX = 5; // the Size slider's range
const MAX_SIZE_PX = 300;

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

// R23: applies a Shift or Alt drag event to the brush. False for an event that is not a brush gesture (a layer drag).
export function applyBrushDrag(store: Pick<StoreApi<ModeState>, 'getState'>, event: DragEvent): boolean {
  const { brush, setBrush, kind } = store.getState();
  const controls = MODE_AVAILABILITY[kind].brushControls;
  switch (event.kind) {
    case 'brush-size':
      setBrush({ sizePx: clamp(brush.sizePx + event.delta * SIZE_PER_PX, MIN_SIZE_PX, MAX_SIZE_PX) });
      return true;
    case 'brush-strength':
      if (!controls.strength) return true; // mask-mode R5: the gesture is understood and does nothing
      setBrush({ strength: brush.strength + event.delta * STRENGTH_PER_PX }); // the store keeps it between 1 and 100
      return true;
    case 'brush-softness':
      if (!controls.softness) return true;
      setBrush({ softness: brush.softness + event.delta * SOFTNESS_PER_PX }); // the store keeps it between 0 and 1
      return true;
    case 'layer-amount':
      return false;
  }
}

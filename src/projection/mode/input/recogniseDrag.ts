import type { Mode } from '../modeStore';

export interface DragModifiers {
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
}

export interface DragPoint {
  x: number;
  y: number;
}

export type DragKind = 'brush-size' | 'brush-strength' | 'brush-softness' | 'layer-amount';

// delta: pixels moved along the axis since the previous event; right and up are positive.
export interface DragEvent {
  kind: DragKind;
  delta: number;
  axis: 'x' | 'y';
}

type Gesture = 'size' | 'strength-softness' | 'layer-amount';

export interface DragState {
  readonly gesture: Gesture;
  readonly start: DragPoint;
  readonly last: DragPoint; // where the last event ended (the press until the axis is chosen)
  readonly axis: 'x' | 'y' | null; // null while an Alt drag has not locked yet
}

// R24: how far an Alt drag must move before its axis is chosen.
export const LOCK_PX = 4;

const isFinitePoint = (point: DragPoint): boolean => Number.isFinite(point.x) && Number.isFinite(point.y);

// R23, R25: the gesture a left press starts, or null when the press is not ours. Shift (size) beats Alt (strength and softness) in Brush
// mode; Ctrl is Layer mode's only gesture. A plain Brush press paints, which the brush tool handles.
export function beginDrag(mode: Mode, modifiers: DragModifiers, point: DragPoint): DragState | null {
  if (!isFinitePoint(point)) return null;
  const gesture: Gesture | null =
    mode === 'brush' ? (modifiers.shift ? 'size' : modifiers.alt ? 'strength-softness' : null) : modifiers.ctrl ? 'layer-amount' : null;
  if (gesture === null) return null;
  return { gesture, start: point, last: point, axis: gesture === 'strength-softness' ? null : 'x' };
}

const movedAlong = (axis: 'x' | 'y', from: DragPoint, to: DragPoint): number => (axis === 'x' ? to.x - from.x : from.y - to.y);

function kindOf(gesture: Gesture, axis: 'x' | 'y'): DragKind {
  if (gesture === 'size') return 'brush-size';
  if (gesture === 'layer-amount') return 'layer-amount';
  return axis === 'x' ? 'brush-softness' : 'brush-strength'; // spec open question 1, settled in M4
}

// R24: the axis of an Alt drag is the larger of the two distances from the press once it passes LOCK_PX (a tie goes to x).
function chooseAxis(start: DragPoint, point: DragPoint): 'x' | 'y' | null {
  const horizontal = Math.abs(point.x - start.x);
  const vertical = Math.abs(point.y - start.y);
  if (Math.max(horizontal, vertical) < LOCK_PX) return null;
  return horizontal >= vertical ? 'x' : 'y';
}

/** One pointer sample of a drag: the new state and the event it makes (null for no movement, a point that is not finite, or an axis not chosen yet). */
export function advanceDrag(state: DragState, point: DragPoint): { state: DragState; event: DragEvent | null } {
  if (!isFinitePoint(point)) return { state, event: null };
  const axis = state.axis ?? chooseAxis(state.start, point);
  if (axis === null) return { state, event: null };
  // The first event after the lock carries everything moved since the press, so nothing is lost.
  const from = state.axis === null ? state.start : state.last;
  const delta = movedAlong(axis, from, point);
  const next: DragState = { ...state, axis, last: point };
  return { state: next, event: delta === 0 ? null : { kind: kindOf(state.gesture, axis), delta, axis } };
}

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

type DragKind ='brush-size' | 'brush-strength' | 'brush-softness' | 'layer-amount';

// delta: pixels moved along the axis since the previous event; right and up are positive.
export interface DragEvent {
  kind: DragKind;
  delta: number;
  axis: 'x' | 'y';
}

type Gesture = 'size' | 'strength-softness' | 'layer-amount';

export interface DragState {
  readonly gesture: Gesture;
  readonly last: DragPoint; // the previous sample (the start until the first move)
  readonly axis: 'x' | 'y' | null; // the direction the movement is read as now; null while an Alt movement has not been read yet
  readonly stretch: { readonly x: number; readonly y: number; readonly length: number }; // net and path movement since the last reading
}

// R24: how far an Alt movement must go (net) before its first reading.
export const LOCK_PX = 4;
// R24: after that the direction is read once per stretch of this much path, and switches only if the other direction is this many times the current one.
export const BIN_PX = 8;
export const SWITCH_RATIO = 2;

const NO_STRETCH = { x: 0, y: 0, length: 0 } as const;

const isFinitePoint = (point: DragPoint): boolean => Number.isFinite(point.x) && Number.isFinite(point.y);

// R23, R25: the gesture a left press starts, or null when the press is not ours. Shift (size) beats Alt (strength and softness) in Brush
// mode; Ctrl is Layer mode's only gesture. A plain Brush press paints, which the brush tool handles.
export function beginDrag(mode: Mode, modifiers: DragModifiers, point: DragPoint): DragState | null {
  if (!isFinitePoint(point)) return null;
  const gesture: Gesture | null =
    mode === 'brush' ? (modifiers.shift ? 'size' : modifiers.alt ? 'strength-softness' : null) : modifiers.ctrl ? 'layer-amount' : null;
  if (gesture === null) return null;
  return { gesture, last: point, axis: gesture === 'strength-softness' ? null : 'x', stretch: NO_STRETCH };
}

// Movement along an axis in the drag's sign: right and up are positive.
const along = (axis: 'x' | 'y', x: number, y: number): number => (axis === 'x' ? x : -y);

// The setting an axis changes, or null when the gesture has nothing on that axis (size and the layer drag are left/right only).
function kindOf(gesture: Gesture, axis: 'x' | 'y'): DragKind | null {
  if (gesture === 'size') return axis === 'x' ? 'brush-size' : null;
  if (gesture === 'layer-amount') return axis === 'x' ? 'layer-amount' : null;
  return axis === 'x' ? 'brush-softness' : 'brush-strength'; // spec open question 1, settled in M4
}

/**
 * R24: reads which way the user means to move. The first reading comes once the net movement passes LOCK_PX (the larger side wins, a tie goes to
 * x). After that each stretch of BIN_PX of path is read on its own: the direction changes only when the stretch's other side is at least
 * SWITCH_RATIO times the current one. Only movement along the current direction makes events, so the crossing component is ignored. When the
 * reading changes, the whole stretch just read counts on the new direction, so nothing is lost.
 */
function readDirection(state: DragState, stretch: DragState['stretch'], step: DragPoint): { axis: 'x' | 'y' | null; delta: number; stretch: DragState['stretch'] } {
  if (state.axis === null) {
    if (Math.max(Math.abs(stretch.x), Math.abs(stretch.y)) < LOCK_PX) return { axis: null, delta: 0, stretch };
    const axis = Math.abs(stretch.x) >= Math.abs(stretch.y) ? 'x' : 'y';
    return { axis, delta: along(axis, stretch.x, stretch.y), stretch: NO_STRETCH };
  }
  const delta = along(state.axis, step.x, step.y);
  if (stretch.length < BIN_PX) return { axis: state.axis, delta, stretch };
  const other = state.axis === 'x' ? 'y' : 'x';
  const current = Math.abs(state.axis === 'x' ? stretch.x : stretch.y);
  const across = Math.abs(other === 'x' ? stretch.x : stretch.y);
  if (across > 0 && across >= SWITCH_RATIO * current) return { axis: other, delta: along(other, stretch.x, stretch.y), stretch: NO_STRETCH };
  return { axis: state.axis, delta, stretch: NO_STRETCH };
}

/** One pointer sample of a drag: the new state and the event it makes (null for no movement, a point that is not finite, an axis not read yet, or a direction the gesture ignores). */
export function advanceDrag(state: DragState, point: DragPoint): { state: DragState; event: DragEvent | null } {
  if (!isFinitePoint(point)) return { state, event: null };
  const dx = point.x - state.last.x;
  const dy = point.y - state.last.y;
  const stretch = { x: state.stretch.x + dx, y: state.stretch.y + dy, length: state.stretch.length + Math.hypot(dx, dy) };
  const read = readDirection(state, stretch, { x: dx, y: dy });
  const next: DragState = { ...state, last: point, axis: read.axis, stretch: read.stretch };
  if (read.axis === null || read.delta === 0) return { state: next, event: null };
  const kind = kindOf(state.gesture, read.axis);
  return { state: next, event: kind === null ? null : { kind, delta: read.delta, axis: read.axis } };
}

import { Line3, Matrix4, Plane, Vector3, type Camera } from 'three';

export type TransformOperation = 'move' | 'rotate' | 'scale';
export type TransformAxis = 'x' | 'y' | 'z' | null;

// 'dragging' is the cursor moving the selection: no button is held, the press only commits.
export type TransformState = { phase: 'idle' } | { phase: 'dragging'; op: TransformOperation; axis: TransformAxis; start: Point; last: Point };

export type TransformInput =
  | { type: 'key'; key: 'g' | 's' | 'r' | 'x' | 'y' | 'z' | 'enter' | 'escape' }
  | { type: 'down' | 'move'; x: number; y: number };

export interface ViewContext {
  camera: Camera;
  pivot: Vector3;
  width: number; // of the viewport, in pixels
  height: number;
  hasSelection: boolean;
  pointer: Point; // where the cursor is now: G, S and R start from here
}

export interface StepResult {
  state: TransformState;
  outcome: 'none' | 'preview' | 'commit' | 'cancel';
  delta: Matrix4 | null; // the world-space change about the pivot, for a preview or a commit
}

interface Point {
  x: number;
  y: number;
}

export const IDLE: TransformState = { phase: 'idle' };

const PIXELS_PER_E_FOLD = 200;
const RADIANS_PER_PIXEL = (0.5 * Math.PI) / 180;
const MIN_SCALE = 0.01;
const AXIS_VECTORS = { x: new Vector3(1, 0, 0), y: new Vector3(0, 1, 0), z: new Vector3(0, 0, 1) } as const;
const OPERATION_OF_KEY = { g: 'move', s: 'scale', r: 'rotate' } as const;

function cameraForward(camera: Camera): Vector3 {
  return camera.getWorldDirection(new Vector3());
}

function toNdc(point: Point, view: ViewContext): Vector3 {
  return new Vector3((point.x / view.width) * 2 - 1, -((point.y / view.height) * 2 - 1), 0);
}

// Where the ray through a pixel meets the plane through the pivot that faces the camera.
function pointOnViewPlane(point: Point, view: ViewContext): Vector3 {
  const near = toNdc(point, view).setZ(-1).unproject(view.camera);
  const far = toNdc(point, view).setZ(1).unproject(view.camera);
  const plane = new Plane().setFromNormalAndCoplanarPoint(cameraForward(view.camera), view.pivot);
  return plane.intersectLine(new Line3(near, far), new Vector3()) ?? view.pivot.clone();
}

function toScreen(world: Vector3, view: ViewContext): Point {
  const ndc = world.clone().project(view.camera);
  return { x: ((ndc.x + 1) / 2) * view.width, y: ((1 - ndc.y) / 2) * view.height };
}

// World units one pixel covers at the pivot, from where two world points one unit apart land on screen.
function worldPerPixel(view: ViewContext): number {
  const right = new Vector3().setFromMatrixColumn(view.camera.matrixWorld, 0);
  const a = toScreen(view.pivot, view);
  const b = toScreen(view.pivot.clone().add(right), view);
  return 1 / Math.max(Math.hypot(b.x - a.x, b.y - a.y), 1e-6);
}

function moveAlongAxis(axis: Vector3, start: Point, now: Point, view: ViewContext): Vector3 {
  const origin = toScreen(view.pivot, view);
  const tip = toScreen(view.pivot.clone().add(axis), view);
  const screenAxis = { x: tip.x - origin.x, y: tip.y - origin.y };
  const length = Math.hypot(screenAxis.x, screenAxis.y);
  const direction = length < 0.01 ? { x: 1, y: 0 } : { x: screenAxis.x / length, y: screenAxis.y / length };
  const dragged = (now.x - start.x) * direction.x + (now.y - start.y) * direction.y; // pixels along the axis as drawn
  const perPixel = worldPerPixel(view);
  const pixelsPerUnit = Math.max(length, 0.25 / perPixel); // an axis seen end-on moves at most four times faster than one seen flat
  return axis.clone().multiplyScalar(dragged / pixelsPerUnit);
}

function aboutPivot(pivot: Vector3, operation: Matrix4): Matrix4 {
  return new Matrix4().makeTranslation(pivot.x, pivot.y, pivot.z).multiply(operation).multiply(new Matrix4().makeTranslation(-pivot.x, -pivot.y, -pivot.z));
}

/** R16: the world-space change about the pivot for a drag from `start` to `now`. */
function computeDelta(op: TransformOperation, axis: TransformAxis, start: Point, now: Point, view: ViewContext): Matrix4 {
  if (op === 'move') {
    const shift = axis ? moveAlongAxis(AXIS_VECTORS[axis], start, now, view) : pointOnViewPlane(now, view).sub(pointOnViewPlane(start, view));
    return new Matrix4().makeTranslation(shift.x, shift.y, shift.z);
  }
  if (op === 'scale') {
    const factor = Math.max(MIN_SCALE, Math.exp((start.y - now.y) / PIXELS_PER_E_FOLD));
    const scale = new Vector3(axis && axis !== 'x' ? 1 : factor, axis && axis !== 'y' ? 1 : factor, axis && axis !== 'z' ? 1 : factor);
    return aboutPivot(view.pivot, new Matrix4().makeScale(scale.x, scale.y, scale.z));
  }
  const angle = (now.x - start.x) * RADIANS_PER_PIXEL;
  const about = axis ? AXIS_VECTORS[axis] : cameraForward(view.camera).negate(); // toward the viewer, so a positive angle is counter-clockwise on screen
  return aboutPivot(view.pivot, new Matrix4().makeRotationAxis(about, angle));
}

function toggleAxis(current: TransformAxis, pressed: 'x' | 'y' | 'z'): TransformAxis {
  return current === pressed ? null : pressed;
}

/** R15: one step of the keyboard transform. The caller turns `delta` into edits and commits or restores according to `outcome`. */
export function stepKeyboardTransform(state: TransformState, input: TransformInput, view: ViewContext): StepResult {
  const unchanged: StepResult = { state, outcome: 'none', delta: null };
  const isOperationKey = input.type === 'key' && input.key in OPERATION_OF_KEY;
  if (state.phase === 'idle') {
    if (input.type === 'key' && isOperationKey && view.hasSelection) return startFromCursor(OPERATION_OF_KEY[input.key as 'g' | 's' | 'r'], null, view.pointer);
    return unchanged;
  }
  if (input.type === 'key') {
    if (input.key === 'escape') return { state: IDLE, outcome: 'cancel', delta: null };
    if (input.key === 'enter') return { state: IDLE, outcome: 'commit', delta: computeDelta(state.op, state.axis, state.start, state.last, view) };
    if (isOperationKey) return startFromCursor(OPERATION_OF_KEY[input.key as 'g' | 's' | 'r'], state.axis, view.pointer);
    if (input.key === 'x' || input.key === 'y' || input.key === 'z') {
      const axis = toggleAxis(state.axis, input.key);
      return { state: { ...state, axis }, outcome: 'preview', delta: computeDelta(state.op, axis, state.start, state.last, view) };
    }
    return unchanged;
  }
  const now = { x: input.x, y: input.y };
  const delta = computeDelta(state.op, state.axis, state.start, now, view);
  if (input.type === 'down') return { state: IDLE, outcome: 'commit', delta };
  return { state: { ...state, last: now }, outcome: 'preview', delta };
}

// A new run of an operation begins where the cursor is, with the selection as it was before any transform (an identity delta).
function startFromCursor(op: TransformOperation, axis: TransformAxis, pointer: Point): StepResult {
  const start = { x: pointer.x, y: pointer.y };
  return { state: { phase: 'dragging', op, axis, start, last: start }, outcome: 'preview', delta: new Matrix4() };
}

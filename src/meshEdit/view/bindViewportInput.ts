import { Vector3, type Camera } from 'three';
import type { StoreApi } from 'zustand';
import { isKeyboardClaimedBy } from '../../projection/mode/input/isKeyboardClaimedBy';
import { IDLE, stepKeyboardTransform, type TransformInput, type TransformOperation, type TransformState } from '../model/keyboardTransform';
import { rasterizeShape, type SelectionShape, type ShapePoint } from '../model/shapeMask';
import type { MeshEditState } from '../meshEditStore';
import type { EditSession } from './editCommands';
import type { ElementIdTarget } from './elementIdTarget';
import type { GizmoPivot } from './gizmoPivot';

interface ViewportInputDeps {
  canvas: HTMLCanvasElement;
  camera: () => Camera;
  session: Pick<
    EditSession,
    'selection' | 'select' | 'toggleHidden' | 'hide' | 'showAll' | 'undo' | 'redo' | 'pivot' | 'isTransforming' | 'beginTransform' | 'previewTransform' | 'commitTransform' | 'cancelTransform'
  >;
  idTarget: Pick<ElementIdTarget, 'pickAt' | 'pickInMask'>;
  gizmo: Pick<GizmoPivot, 'isHot' | 'setOperation'>;
  store: StoreApi<MeshEditState>;
  invalidate(): void;
  keys?: Pick<Document, 'addEventListener' | 'removeEventListener'>;
}

/** A press that moves less than this many pixels is a click (R6). */
const CLICK_SLOP_PX = 4;
const LASSO_STEP_PX = 2;
const OPERATION_KEYS: Record<string, TransformOperation> = { g: 'move', s: 'scale', r: 'rotate' };
// Blender's Z-up letters (R15): the Y key is the scene's depth axis (three's Z) and the Z key its vertical axis (three's Y).
const AXIS_OF_KEY = { x: 'x', y: 'z', z: 'y' } as const;

interface Press {
  start: ShapePoint;
  shift: boolean;
  alt: boolean;
  ctrl: boolean;
  shape: SelectionShape | null;
}

/**
 * Routes the pointer and the keys of the mesh edit mode to the session (R6, R7, R9, R10, R14, R15, R23): click and drag selection, Ctrl + click
 * hide, the G / S / R keyboard transform, H, Alt + H, B, L, Esc and undo/redo. Returns the function that removes every listener and drops any
 * open gesture. The right and middle buttons are the camera's and never reach here.
 */
export function bindViewportInput({ canvas, camera, session, idTarget, gizmo, store, invalidate, keys = document }: ViewportInputDeps): () => void {
  let machine: TransformState = IDLE;
  let press: Press | null = null;
  let overCanvas = false;
  let cursor: ShapePoint = { x: 0, y: 0 }; // the last place the pointer was seen, in canvas pixels: where G, S and R start

  const local = (event: MouseEvent): ShapePoint => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  const setMachine = (next: TransformState): void => {
    machine = next;
    store.getState().setTransform(next);
  };
  const dropGestures = (): void => {
    press = null;
    store.getState().setShape(null);
    if (machine.phase !== 'idle') {
      session.cancelTransform();
      setMachine(IDLE);
    }
    invalidate();
  };

  function step(input: TransformInput): void {
    const result = stepKeyboardTransform(machine, input, {
      camera: camera(),
      pivot: session.pivot() ?? new Vector3(),
      width: canvas.clientWidth,
      height: canvas.clientHeight,
      hasSelection: session.selection().size > 0,
      pointer: cursor,
    });
    const startedBy = input.type === 'key' ? OPERATION_KEYS[input.key] : undefined;
    setMachine(result.state);
    if (startedBy && result.state.phase === 'dragging') {
      store.getState().setGizmo(startedBy);
      gizmo.setOperation(startedBy);
    }
    if (result.outcome === 'cancel') session.cancelTransform();
    if (result.outcome === 'preview' || result.outcome === 'commit') {
      if (!session.isTransforming()) session.beginTransform();
      if (result.delta) session.previewTransform(result.delta);
      if (result.outcome === 'commit') session.commitTransform();
    }
    invalidate();
  }

  function clickAt(point: ShapePoint, shift: boolean, ctrl: boolean): void {
    if (ctrl) {
      // What is exactly under the cursor first, so a hidden part that only comes within reach does not beat the visible one pointed at.
      const id = idTarget.pickAt(point.x, point.y, 'hidden', 0) || idTarget.pickAt(point.x, point.y, 'visible', 0) || idTarget.pickAt(point.x, point.y, 'hidden') || idTarget.pickAt(point.x, point.y, 'visible');
      if (id !== 0) session.toggleHidden(id);
      return;
    }
    const id = idTarget.pickAt(point.x, point.y, 'visible');
    if (shift) {
      if (id !== 0) session.select('toggle', [id]);
    } else {
      session.select('replace', id === 0 ? [] : [id]);
    }
  }

  function finishShape(shape: SelectionShape, shift: boolean, alt: boolean): void {
    const mask = rasterizeShape(shape, canvas.clientWidth, canvas.clientHeight);
    session.select(alt ? 'remove' : shift ? 'add' : 'replace', [...idTarget.pickInMask(mask)]);
  }

  const onPointerEnter = (event: MouseEvent): void => {
    overCanvas = true;
    cursor = local(event);
  };
  const onPointerLeave = (): void => {
    overCanvas = false;
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || store.getState().locked) return;
    if (machine.phase === 'dragging') {
      step({ type: 'down', ...local(event) }); // R15: while a keyboard transform runs the press commits it and does nothing else
      return;
    }
    if (gizmo.isHot() || press !== null) return;
    try {
      if (typeof event.pointerId === 'number') canvas.setPointerCapture?.(event.pointerId);
    } catch {
      // capture is a convenience: the window listeners still follow the pointer
    }
    const point = local(event);
    press ={ start: point, shift: event.shiftKey, alt: event.altKey, ctrl: event.ctrlKey || event.metaKey, shape: null };
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (event.target === canvas) overCanvas = true;
    const point = local(event);
    cursor = point;
    if (machine.phase === 'dragging') {
      step({ type: 'move', ...point });
      return;
    }
    if (!press || press.ctrl) return;
    if (!press.shape) {
      if (Math.hypot(point.x - press.start.x, point.y - press.start.y) < CLICK_SLOP_PX) return;
      press.shape = { kind: store.getState().tool, points: [press.start, point] };
    } else if (press.shape.kind === 'box') {
      press.shape = { kind: 'box', points: [press.start, point] };
    } else {
      const last = press.shape.points[press.shape.points.length - 1]!;
      if (Math.hypot(point.x - last.x, point.y - last.y) >= LASSO_STEP_PX) press.shape = { kind: 'lasso', points: [...press.shape.points, point] };
    }
    store.getState().setShape(press.shape);
    invalidate();
  };

  const onPointerUp = (event: PointerEvent): void => {
    if ((event.buttons & 1) !== 0) return; // another button is still down: the left one has not been released
    if (machine.phase === 'dragging') return; // R15: only the press commits; letting go of a button changes nothing
    const point = local(event);
    const finished = press;
    press = null;
    store.getState().setShape(null);
    if (!finished || event.button !== 0) return;
    if (finished.shape) finishShape(finished.shape, finished.shift, finished.alt);
    else if (Math.hypot(point.x - finished.start.x, point.y - finished.start.y) < CLICK_SLOP_PX) clickAt(point, finished.shift, finished.ctrl);
    invalidate();
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (isKeyboardClaimedBy(event.target) || store.getState().locked) return;
    if (machine.phase === 'idle' && session.isTransforming()) return; // a gizmo drag owns the selection and the history until it is released (R9, R14)
    const name = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    const command = event.ctrlKey || event.metaKey;
    if (command && (name === 'z' || name === 'y')) {
      event.preventDefault();
      dropGestures();
      if (name === 'y' || event.shiftKey) session.redo();
      else session.undo();
      return;
    }
    if (command) return;
    if (name === 'Escape') {
      if (machine.phase !== 'idle') step({ type: 'key', key: 'escape' });
      else store.getState().requestExit(); // R9: with nothing running Esc applies and closes the mode
      return;
    }
    if (name === 'Enter') {
      if (machine.phase === 'idle') return;
      event.preventDefault(); // a focused toolbar button must not also fire
      step({ type: 'key', key: 'enter' });
      return;
    }
    if (name === 'h') {
      event.preventDefault();
      dropGestures();
      if (event.altKey) session.showAll();
      else if (session.selection().size > 0) session.hide([...session.selection()]);
      return;
    }
    if (event.altKey) return;
    if (name === 'b' || name === 'l') {
      store.getState().setTool(name === 'b' ? 'box' : 'lasso');
      return;
    }
    if (name in OPERATION_KEYS && overCanvas) {
      press = null; // a click or shape begun before the key is dropped: the transform owns the next press
      store.getState().setShape(null);
      step({ type: 'key', key: name as 'g' | 's' | 'r' });
    } else if ((name === 'x' || name === 'y' || name === 'z') && machine.phase !== 'idle') step({ type: 'key', key: AXIS_OF_KEY[name] });
  };

  canvas.addEventListener('pointerenter', onPointerEnter);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', dropGestures);
  window.addEventListener('blur', dropGestures);
  keys.addEventListener('keydown', onKeyDown as EventListener);
  return () => {
    dropGestures();
    canvas.removeEventListener('pointerenter', onPointerEnter);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', dropGestures);
    window.removeEventListener('blur', dropGestures);
    keys.removeEventListener('keydown', onKeyDown as EventListener);
  };
}

import type { StoreApi } from 'zustand';
import type { EngineError } from '../../engine';
import type { ViewportHandle } from '../../../viewport';
import type { ModeSession } from '../modeSession';
import type { ModeState } from '../modeStore';
import { applyBrushDrag } from '../tools/adjustBrush';
import { createLayerDrag } from '../tools/dragLayerWeights';
import { createBrushStroke } from '../tools/paintBrush';
import { advanceDrag, beginDrag, type DragPoint, type DragState } from './recogniseDrag';

interface ModePointerDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'getSnapshot' | 'beginStroke' | 'endStroke' | 'stamp' | 'applyLayerDrag'>;
  handle: Pick<ViewportHandle, 'pickSurfacePoint' | 'worldRadiusAt'>;
  onEdited: () => void; // after a closed stroke or layer drag (the app autosaves)
  onError: (error: EngineError) => void;
  redraw?: () => void; // after each sample that reached a tool: the viewport draws only on request, and a stroke changes the picture without changing the session's snapshot
  clock?: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;
  isBlocked?: () => boolean; // Exit, Bake or a bake in progress (R29, R30)
}

interface ModePointer {
  attach(canvas: HTMLCanvasElement): () => void; // returns detach, which also closes any open gesture
  closeOpenStroke(): void; // for Reset and the like: ends any open gesture, safe at any time
  strokeRadiusWorld(): number | null; // the world radius fixed at the start of the open stroke (R22), for the cursor
}

// What the left button is doing now: painting or dragging the layer weights.
type Gesture = { kind: 'paint' } | { kind: 'layer' };

/**
 * Routes the left button on the canvas to the brush in Brush mode (mode R10, R20, R30) and, with no button, modifier + movement to the tools
 * (R11, R23-R25): Shift + moving changes the brush size, Alt + moving strength and softness, and in Layer mode Ctrl + moving drags the layer
 * weights. Pointer moves are only noted; one sample per animation frame goes to the tool, and the release (or Ctrl up) delivers the latest sample
 * before it ends the gesture. The right and middle buttons are the viewport's. Blur, Escape, any other key during a layer drag, closeOpenStroke
 * and detach end any open gesture, so no stroke is left open.
 */
export function createModePointer({ store, session, handle, onEdited, onError, redraw = () => undefined, clock = window, isBlocked = () => false }: ModePointerDeps): ModePointer {
  const brush = createBrushStroke({ store, session, handle, onEdited, onError });
  const layer = createLayerDrag({ store, session, onEdited, onError });
  let gesture: Gesture | null = null;
  let latest: DragPoint = { x: 0, y: 0 };
  let frame: number | null = null;
  let moved = false; // the pointer moved since the last sample went to the brush
  let lastFrameTime: number | null = null; // the timestamp of the previous frame of the paint loop
  let canvasElement: HTMLCanvasElement | null = null;
  let hoverAdjust: DragState | null = null; // the Shift or Alt movement in progress while no button is down
  let layerRestartBlocked = false; // another key ended the Layer drag: no new one until Ctrl is let go

  const cancelFrame = (): void => {
    if (frame !== null) clock.cancelAnimationFrame(frame);
    frame = null;
  };

  // Contract guarantee: no stamp or drag reaches the engine while the pointer is outside the canvas.
  const isOutsideCanvas = (): boolean => {
    const rect = canvasElement?.getBoundingClientRect();
    return rect !== undefined && (latest.x < rect.left || latest.x > rect.right || latest.y < rect.top || latest.y > rect.bottom);
  };

  // Delivers the latest noted position to the tool of the open gesture; the brush only gets a position that is new. Returns whether the
  // brush placed a path stamp.
  const deliver = (): boolean => {
    if (gesture === null || isOutsideCanvas()) return false;
    if (gesture.kind === 'layer') {
      layer.move(latest);
      redraw();
      return false;
    }
    if (!moved) return false;
    moved = false;
    const placed = brush.move(latest.x, latest.y);
    redraw();
    return placed;
  };

  // One frame per animation frame while a gesture is open. A Layer drag only samples after a move. A paint gesture goes on while the button
  // is held: a frame that placed no path stamp (the pointer is still, or between two stamps) adds a build-up stamp at the last point, so
  // holding the brush in one place keeps painting (R10).
  const scheduleFrame = (): void => {
    frame ??= clock.requestAnimationFrame((time) => {
      frame = null;
      const placed = deliver();
      if (gesture?.kind !== 'paint') return;
      const seconds = lastFrameTime === null ? 0 : Math.max(0, (time - lastFrameTime) / 1000);
      lastFrameTime = time;
      if (!placed && !isOutsideCanvas() && brush.buildUp(seconds)) redraw();
      scheduleFrame();
    });
  };

  // R23, R24: with no button down, Shift (size) or Alt (strength and softness) turns the movement into a brush change. Letting go of the
  // modifier, or pressing another one, ends the movement, so the next one starts a new axis lock.
  const adjustBrushByMovement = (event: PointerEvent): void => {
    const point = { x: event.clientX, y: event.clientY };
    const started = beginDrag(store.getState().mode, { shift: event.shiftKey, alt: event.altKey, ctrl: false }, point);
    if (started === null || hoverAdjust === null || hoverAdjust.gesture !== started.gesture) {
      hoverAdjust = started;
      return;
    }
    const step = advanceDrag(hoverAdjust, point);
    hoverAdjust = step.state;
    if (step.event !== null) applyBrushDrag(store, step.event);
  };

  const finish = (): void => {
    cancelFrame();
    brush.end();
    layer.end();
    gesture = null;
    moved = false;
    lastFrameTime = null;
  };

  // R11, R25: in Layer mode, Ctrl held + moving the mouse (no button) is the weight drag. It starts at the first such move over the canvas.
  const startLayerByMovement = (event: PointerEvent): void => {
    if (!event.ctrlKey) {
      layerRestartBlocked = false;
      return;
    }
    if (layerRestartBlocked || isBlocked() || session.getSnapshot().phase !== 'ready') return;
    latest = { x: event.clientX, y: event.clientY };
    if (isOutsideCanvas()) return;
    gesture = { kind: 'layer' };
    layer.start(latest);
  };

  // Ctrl let go (key-up, or a move that reports it up): the last movement counts, then the drag closes as one undo entry.
  const endLayerDrag = (): void => {
    if (gesture?.kind !== 'layer') return;
    if (frame !== null) {
      cancelFrame();
      deliver();
    }
    finish();
  };

  const onPress = (event: PointerEvent): void => {
    if (event.button !== 0 || gesture !== null || isBlocked() || session.getSnapshot().phase !== 'ready') return;
    if (store.getState().mode === 'layer') return; // a press in Layer mode does nothing: its gesture takes no button (R11, R25)
    const point = { x: event.clientX, y: event.clientY };
    hoverAdjust = null;
    latest = point;
    if (typeof event.pointerId === 'number') {
      try {
        (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
      } catch {
        // capture is a convenience: the window listeners still follow the pointer
      }
    }
    gesture = { kind: 'paint' };
    moved = false;
    lastFrameTime = null;
    brush.start(point.x, point.y);
    redraw();
    scheduleFrame();
  };

  const onMove = (event: PointerEvent): void => {
    if (gesture === null) {
      if (event.buttons !== 0) hoverAdjust = null;
      else if (store.getState().mode === 'layer') startLayerByMovement(event);
      else adjustBrushByMovement(event);
      return;
    }
    if (gesture.kind === 'layer' && !event.ctrlKey) {
      endLayerDrag();
      return;
    }
    latest = { x: event.clientX, y: event.clientY };
    moved = true;
    scheduleFrame();
  };

  const onRelease = (event: PointerEvent): void => {
    // The gesture ends when the left button is no longer held: with chorded buttons the only pointerup names the last one released.
    if (gesture === null || (event.buttons & 1) !== 0) return;
    cancelFrame();
    deliver();
    finish();
  };

  const onEscapeOrBlur = (): void => finish();

  return {
    attach(canvas) {
      canvasElement = canvas;
      const onKey = (event: KeyboardEvent): void => {
        if (event.key === 'Control') return;
        if (gesture?.kind === 'layer') layerRestartBlocked = true; // Ctrl+Z and the like end the drag; it restarts only after Ctrl is let go
        if (event.key === 'Escape' || gesture?.kind === 'layer') finish();
      };
      const onKeyUp = (event: KeyboardEvent): void => {
        if (event.key !== 'Control') return;
        layerRestartBlocked = false;
        endLayerDrag();
      };
      canvas.addEventListener('pointerdown', onPress);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onRelease);
      window.addEventListener('pointercancel', onEscapeOrBlur);
      window.addEventListener('blur', onEscapeOrBlur);
      window.addEventListener('keydown', onKey);
      window.addEventListener('keyup', onKeyUp);
      return () => {
        finish();
        canvas.removeEventListener('pointerdown', onPress);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onRelease);
        window.removeEventListener('pointercancel', onEscapeOrBlur);
        window.removeEventListener('blur', onEscapeOrBlur);
        window.removeEventListener('keydown', onKey);
        window.removeEventListener('keyup', onKeyUp);
      };
    },
    closeOpenStroke() {
      if (frame !== null) {
        cancelFrame();
        deliver(); // the last movement counts; blur, Escape and detach drop it
      }
      finish();
    },
    strokeRadiusWorld: brush.strokeRadiusWorld,
  };
}

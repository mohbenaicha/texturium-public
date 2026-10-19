import type { StoreApi } from 'zustand';
import type { EngineError } from '../../engine';
import type { ViewportHandle } from '../../../viewport';
import type { ModeSession } from '../modeSession';
import type { ModeState } from '../modeStore';
import { applyBrushDrag } from '../tools/adjustBrush';
import { createLayerDrag } from '../tools/dragLayerWeights';
import { createBrushStroke } from '../tools/paintBrush';
import { advanceDrag, beginDrag, type DragPoint, type DragState } from './recogniseDrag';

export interface ModePointerDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'getSnapshot' | 'beginStroke' | 'endStroke' | 'stamp' | 'applyLayerDrag'>;
  handle: Pick<ViewportHandle, 'pickSurfacePoint' | 'worldRadiusAt'>;
  onEdited: () => void; // after a closed stroke or layer drag (the app autosaves)
  onError: (error: EngineError) => void;
  clock?: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame'>;
  isBlocked?: () => boolean; // Exit, Bake or a bake in progress (R29, R30)
}

export interface ModePointer {
  attach(canvas: HTMLCanvasElement): () => void; // returns detach, which also closes any open gesture
  closeOpenStroke(): void; // for Reset and the like: ends any open gesture, safe at any time
  strokeRadiusWorld(): number | null; // the world radius fixed at the start of the open stroke (R22), for the cursor
}

// What the left button is doing now: painting, adjusting the brush (no engine call), or dragging the layer weights.
type Gesture = { kind: 'paint' } | { kind: 'adjust'; drag: DragState } | { kind: 'layer' };

/**
 * Routes the left button on the canvas to the tool for the current mode and modifiers (mode R10, R11, R20, R23-R25, R30). Pointer moves are
 * only noted; one sample per animation frame goes to the tool, and the release delivers the latest sample before it ends the gesture. The
 * right and middle buttons are the viewport's. Blur, Escape, closeOpenStroke and detach end any open gesture, so no stroke is left open.
 */
export function createModePointer({ store, session, handle, onEdited, onError, clock = window, isBlocked = () => false }: ModePointerDeps): ModePointer {
  const brush = createBrushStroke({ store, session, handle, onEdited, onError });
  const layer = createLayerDrag({ store, session, onEdited, onError });
  let gesture: Gesture | null = null;
  let latest: DragPoint = { x: 0, y: 0 };
  let frame: number | null = null;
  let canvasElement: HTMLCanvasElement | null = null;

  const cancelFrame = (): void => {
    if (frame !== null) clock.cancelAnimationFrame(frame);
    frame = null;
  };

  // Contract guarantee: no stamp or drag reaches the engine while the pointer is outside the canvas.
  const isOutsideCanvas = (): boolean => {
    const rect = canvasElement?.getBoundingClientRect();
    return rect !== undefined && (latest.x < rect.left || latest.x > rect.right || latest.y < rect.top || latest.y > rect.bottom);
  };

  // Delivers the latest noted position to the tool of the open gesture.
  const deliver = (): void => {
    if (gesture === null) return;
    if (gesture.kind === 'paint') {
      if (!isOutsideCanvas()) brush.move(latest.x, latest.y);
    } else if (gesture.kind === 'layer') {
      if (!isOutsideCanvas()) layer.move(latest);
    } else {
      const step = advanceDrag(gesture.drag, latest);
      gesture = { kind: 'adjust', drag: step.state };
      if (step.event !== null) applyBrushDrag(store, step.event);
    }
  };

  const finish = (): void => {
    cancelFrame();
    brush.end();
    layer.end();
    gesture = null;
  };

  const onPress = (event: PointerEvent): void => {
    if (event.button !== 0 || gesture !== null || isBlocked() || session.getSnapshot().phase !== 'ready') return;
    const point = { x: event.clientX, y: event.clientY };
    const modifiers = { shift: event.shiftKey, alt: event.altKey, ctrl: event.ctrlKey };
    const { mode } = store.getState();
    const drag = beginDrag(mode, modifiers, point);
    if (mode === 'layer' && drag === null) return; // a plain press in Layer mode does nothing (R25)
    latest = point;
    if (typeof event.pointerId === 'number') {
      try {
        (event.currentTarget as Element | null)?.setPointerCapture?.(event.pointerId);
      } catch {
        // capture is a convenience: the window listeners still follow the pointer
      }
    }
    if (mode === 'layer') {
      gesture = { kind: 'layer' };
      layer.start(point);
    } else if (drag !== null) {
      gesture = { kind: 'adjust', drag };
    } else {
      gesture = { kind: 'paint' };
      brush.start(point.x, point.y);
    }
  };

  const onMove = (event: PointerEvent): void => {
    if (gesture === null) return;
    latest = { x: event.clientX, y: event.clientY };
    frame ??= clock.requestAnimationFrame(() => {
      frame = null;
      deliver();
    });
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
        if (event.key === 'Escape') finish();
      };
      canvas.addEventListener('pointerdown', onPress);
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onRelease);
      window.addEventListener('pointercancel', onEscapeOrBlur);
      window.addEventListener('blur', onEscapeOrBlur);
      window.addEventListener('keydown', onKey);
      return () => {
        finish();
        canvas.removeEventListener('pointerdown', onPress);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onRelease);
        window.removeEventListener('pointercancel', onEscapeOrBlur);
        window.removeEventListener('blur', onEscapeOrBlur);
        window.removeEventListener('keydown', onKey);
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

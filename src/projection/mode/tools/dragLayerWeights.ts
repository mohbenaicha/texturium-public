import type { StoreApi } from 'zustand';
import type { EngineError, LayerDrag as EngineLayerDrag } from '../../engine';
import { advanceDrag, beginDrag, type DragPoint, type DragState } from '../input/recogniseDrag';
import type { ModeSession } from '../modeSession';
import { layerOperation, type ModeState } from '../modeStore';

// How many pixels of drag are the full 0-1 range; tuned in the app, not fixed by the spec (mode tasks, risks).
export const PX_PER_FULL_RANGE = 400;

interface LayerDragDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'getSnapshot' | 'beginStroke' | 'endStroke' | 'applyLayerDrag'>;
  onEdited: () => void; // after a closed drag (the app autosaves)
  onError: (error: EngineError) => void;
}

export interface LayerDrag {
  start(point: DragPoint): void; // Ctrl + left press in Layer mode
  move(point: DragPoint): void; // the pointer, once per animation frame
  end(): void; // release, blur, Escape or unmount: closes any open drag, safe to call at any time
  isOpen(): boolean;
}

// The press as a drag in Layer mode: the recogniser owns the axis and the sign (R25).
const LAYER_PRESS = { shift: false, alt: false, ctrl: true } as const;

/**
 * The Layer-mode drag (mode R11, R15, R25, R28): holding Ctrl and moving the mouse right (no button) adds or equalizes the active layers, left
 * removes or restores toward the default. Each frame sends the movement since the previous call as a fraction of PX_PER_FULL_RANGE. The operation
 * is fixed at start, and the engine stroke is begun at the first movement, so no empty undo entry is left.
 */
export function createLayerDrag({ store, session, onEdited, onError }: LayerDragDeps): LayerDrag {
  let state: DragState | null = null; // the press, until it is released or fails
  let pressOp: EngineLayerDrag['op'] = 'add-remove'; // the toggle as it was at the press
  let open: { op: EngineLayerDrag['op']; failed: boolean } | null = null;

  const isReady = (): boolean => session.getSnapshot().phase === 'ready';

  const send = (stroke: { op: EngineLayerDrag['op']; failed: boolean }, delta: number): void => {
    const result = session.applyLayerDrag({ op: stroke.op, amount: delta / PX_PER_FULL_RANGE });
    if (result.ok) return;
    stroke.failed = true;
    onError(result.error);
  };

  const begin = (): boolean => {
    const current = store.getState();
    if (!current.activeLayers.some(Boolean)) return false; // nothing to edit: no empty undo entry
    const begun = session.beginStroke();
    if (!begun.ok) {
      state = null;
      onError(begun.error);
      return false;
    }
    open = { op: pressOp, failed: false };
    return true;
  };

  return {
    start(point) {
      if (state !== null || open !== null || !isReady()) return;
      state = beginDrag('layer', LAYER_PRESS, point);
      pressOp = layerOperation(store.getState());
    },
    move(point) {
      if (state === null || !isReady()) return;
      const step = advanceDrag(state, point);
      state = step.state;
      if (step.event === null) return;
      if (open === null && !begin()) return;
      if (open !== null && !open.failed) send(open, step.event.delta);
    },
    end() {
      state = null;
      if (open === null) return;
      open = null;
      session.endStroke();
      onEdited();
    },
    isOpen: () => open !== null,
  };
}

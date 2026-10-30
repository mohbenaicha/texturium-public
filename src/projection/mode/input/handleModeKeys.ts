import type { StoreApi } from 'zustand';
import type { Viewport } from '../../../viewport';
import type { ModeSession } from '../modeSession';
import type { ModeState, Operation } from '../modeStore';
import { createLayerClickGate } from './createLayerClickGate';
import { isKeyboardClaimedBy } from './isKeyboardClaimedBy';
import { toggleLayerActive } from './toggleLayerActive';

interface ModeKeyDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'undo' | 'redo' | 'layerCoverageMaterial' | 'setLayerActive'>;
  viewport: Pick<Viewport, 'flashMaterial'>;
  isBlocked?: () => boolean; // true while input must do nothing (a bake is running, mode R29)
}

type ModeKeyHandler = ((event: KeyboardEvent) => void) & { dispose(): void }; // dispose drops a held layer key press

const OPERATION_KEYS: Readonly<Record<string, Operation>> = { a: 'add', s: 'remove', e: 'equalize', r: 'restore' };

/**
 * The keyboard of projection mode (mode R5, R9, R15-R17): Tab flips Brush and Layer, A/S/E/R pick the operation, Ctrl/Cmd+Z and Ctrl+Shift+Z or Ctrl+Y
 * undo and redo, and 1-6 switch a layer on or off, a second press of the same key within 300 ms flashing its coverage instead. Returns the keydown listener.
 */
export function createModeKeyHandler({ store, session, viewport, isBlocked }: ModeKeyDeps): ModeKeyHandler {
  const layerGate = createLayerClickGate({
    onSingle: (layer) => void toggleLayerActive(store, session, layer),
    onDouble: (layer) => {
      const material = session.layerCoverageMaterial(layer);
      if (material.ok) viewport.flashMaterial(material.value).catch(() => undefined);
    },
  });

  const handler = (event: KeyboardEvent): void => {
    if (isBlocked?.() === true || isKeyboardClaimedBy(event.target)) return;
    const key = event.key.toLowerCase();
    const shortcut = event.ctrlKey || event.metaKey;

    if (shortcut && !event.altKey && (key === 'z' || (key === 'y' && event.ctrlKey && !event.metaKey))) {
      event.preventDefault();
      if (key === 'z' && !event.shiftKey) session.undo();
      else session.redo();
      return;
    }
    if (shortcut || event.altKey || event.repeat) return;

    if (key === 'tab') {
      event.preventDefault();
      store.getState().toggleMode();
    } else if (key in OPERATION_KEYS) {
      event.preventDefault();
      store.getState().selectOperation(OPERATION_KEYS[key] as Operation);
    } else if (key.length === 1 && key >= '1' && key <= '6') {
      event.preventDefault();
      layerGate.click(Number(key) - 1);
    }
  };
  return Object.assign(handler, { dispose: layerGate.dispose });
}

/** Listens for keydown on `target` (the window) with a mode key handler; the returned function removes it, which releases Tab and the digits. */
export function attachModeKeys(target: EventTarget, deps: ModeKeyDeps): () => void {
  const handler = createModeKeyHandler(deps);
  const listener = (event: Event): void => handler(event as KeyboardEvent);
  target.addEventListener('keydown', listener);
  return () => {
    target.removeEventListener('keydown', listener);
    handler.dispose();
  };
}

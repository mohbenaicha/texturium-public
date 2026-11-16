import type { StoreApi } from 'zustand';
import type { ModeSession } from '../modeSession';
import type { ModeState, Operation } from '../modeStore';
import { isKeyboardClaimedBy } from './isKeyboardClaimedBy';
import { pressLayer } from './pressLayer';

interface ModeKeyDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'undo' | 'redo' | 'setLayerActive'>;
  isBlocked?: () => boolean; // true while input must do nothing (a bake is running, mode R29)
}

const OPERATION_KEYS: Readonly<Record<string, Operation>> = { a: 'add', s: 'remove', e: 'equalize', r: 'restore' };

/**
 * The keyboard of projection mode (mode R5, R9, R15-R17): Tab flips Brush and Layer, A/S/E/R pick the operation, Ctrl/Cmd+Z and Ctrl+Shift+Z or Ctrl+Y
 * undo and redo, and 1-6 switch a layer on or off and flash it, once per press. Returns the keydown listener.
 */
export function createModeKeyHandler({ store, session, isBlocked }: ModeKeyDeps): (event: KeyboardEvent) => void {
  return (event) => {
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
      void pressLayer(store, session, Number(key) - 1);
    }
  };
}

/** Listens for keydown on `target` (the window) with a mode key handler; the returned function removes it, which releases Tab and the digits. */
export function attachModeKeys(target: EventTarget, deps: ModeKeyDeps): () => void {
  const handler = createModeKeyHandler(deps);
  const listener = (event: Event): void => handler(event as KeyboardEvent);
  target.addEventListener('keydown', listener);
  return () => target.removeEventListener('keydown', listener);
}

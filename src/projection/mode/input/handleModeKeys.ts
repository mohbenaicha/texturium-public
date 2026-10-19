import type { StoreApi } from 'zustand';
import type { Viewport } from '../../../viewport';
import type { ModeSession } from '../modeSession';
import type { ModeState, Operation } from '../modeStore';

export interface ModeKeyDeps {
  store: Pick<StoreApi<ModeState>, 'getState'>;
  session: Pick<ModeSession, 'undo' | 'redo' | 'layerCoverageMaterial' | 'setLayerActive'>;
  viewport: Pick<Viewport, 'flashMaterial'>;
  now?: () => number; // milliseconds, for the double-press window; Date.now by default
  isBlocked?: () => boolean; // true while input must do nothing (a bake is running, mode R29)
}

const DOUBLE_PRESS_MS = 300;
const OPERATION_KEYS: Readonly<Record<string, Operation>> = { a: 'add', s: 'remove', e: 'equalize', r: 'restore' };
const NON_TEXT_INPUTS: ReadonlySet<string> = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset', 'image', 'file']);

// Text entry, a select or a dialog has focus: the keys belong to it (a slider or a button does not take letters, so they still work there).
function isKeyboardClaimedBy(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('textarea, select, dialog, [role="dialog"], [role="alertdialog"], [contenteditable=""], [contenteditable="true"]') !== null) return true;
  if ((target as HTMLElement).isContentEditable === true) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

/**
 * The keyboard of projection mode (mode R5, R9, R15-R17): Tab flips Brush and Layer, A/S/E/R pick the operation, Ctrl/Cmd+Z and Ctrl+Shift+Z or Ctrl+Y
 * undo and redo, and 1-6 flash a layer's coverage, a second press within 300 ms switching that layer on or off. Returns the keydown listener.
 */
export function createModeKeyHandler({ store, session, viewport, now = Date.now, isBlocked }: ModeKeyDeps): (event: KeyboardEvent) => void {
  let lastDigit: { key: string; at: number } | null = null;

  const pressLayerKey = (key: string): void => {
    const layer = Number(key) - 1;
    const at = now();
    if (lastDigit !== null && lastDigit.key === key && at - lastDigit.at <= DOUBLE_PRESS_MS) {
      lastDigit = null;
      store.getState().toggleLayerActive(layer);
      session.setLayerActive(layer, store.getState().activeLayers[layer] === true);
      return;
    }
    lastDigit = { key, at };
    const material = session.layerCoverageMaterial(layer);
    if (material.ok) viewport.flashMaterial(material.value).catch(() => undefined);
  };

  return (event) => {
    if (isBlocked?.() === true || isKeyboardClaimedBy(event.target)) return;
    const key = event.key.toLowerCase();
    const shortcut = event.ctrlKey || event.metaKey;

    if (shortcut && !event.altKey && (key === 'z' || (key === 'y' && event.ctrlKey && !event.metaKey))) {
      event.preventDefault();
      lastDigit = null;
      if (key === 'z' && !event.shiftKey) session.undo();
      else session.redo();
      return;
    }
    if (shortcut || event.altKey || event.repeat) return;

    if (key === 'tab') {
      event.preventDefault();
      lastDigit = null;
      store.getState().toggleMode();
    } else if (key in OPERATION_KEYS) {
      event.preventDefault();
      lastDigit = null;
      store.getState().selectOperation(OPERATION_KEYS[key] as Operation);
    } else if (key.length === 1 && key >= '1' && key <= '6') {
      event.preventDefault();
      pressLayerKey(key);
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

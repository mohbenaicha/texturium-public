// @vitest-environment jsdom
import type { Material } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { attachModeKeys, createModeKeyHandler } from '../../../../src/projection/mode/input/handleModeKeys';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createFakeProjectionSession } from '../fakeProjectionSession';

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
});
afterEach(() => {
  vi.useRealTimers();
});

function setup() {
  const store = createModeStore();
  const session = createFakeProjectionSession();
  const flashed: Material[] = [];
  const flashMaterial = vi.fn(async (material: Material) => void flashed.push(material));
  const handler = createModeKeyHandler({ store, session, viewport: { flashMaterial } });
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    handler(event);
    return event;
  };
  return { store, session, flashMaterial, flashed, handler, press };
}

describe('mode keys: Tab and operations', () => {
  it('R5 Tab switches between Brush and Layer mode and is default-prevented', () => {
    const { store, press } = setup();
    expect(press('Tab').defaultPrevented).toBe(true);
    expect(store.getState().mode).toBe('layer');
    press('Tab', { shiftKey: true });
    expect(store.getState().mode).toBe('brush');
  });

  it('R5 Tab is left to the browser once the handler is detached, and while a text field or dialog has focus', () => {
    const store = createModeStore();
    const target = new EventTarget();
    const detach = attachModeKeys(target, { store, session: createFakeProjectionSession(), viewport: { flashMaterial: vi.fn(async () => undefined) } });
    const tab = (): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
      target.dispatchEvent(event);
      return event;
    };
    expect(tab().defaultPrevented).toBe(true);
    detach();
    expect(tab().defaultPrevented).toBe(false);
    expect(store.getState().mode).toBe('layer'); // only the first press counted

    const { press, store: second } = setup();
    const input = document.body.appendChild(document.createElement('input'));
    const select = document.body.appendChild(document.createElement('select'));
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    const inside = dialog.appendChild(document.createElement('button'));
    for (const where of [input, select, inside]) expect(press('Tab', {}, where).defaultPrevented).toBe(false);
    expect(second.getState().mode).toBe('brush');
  });

  it('R9 A, S, E and R choose Add, Remove, Equalize and Restore in Brush mode, any case', () => {
    const { store, press } = setup();
    for (const [key, operation] of [['s', 'remove'], ['E', 'equalize'], ['r', 'restore'], ['A', 'add']] as const) {
      press(key);
      expect(store.getState().operation).toBe(operation);
    }
  });

  it('R9 in Layer mode A and E work, and S and R change nothing', () => {
    const { store, press } = setup();
    press('Tab');
    press('e');
    expect(store.getState().operation).toBe('equalize');
    expect(press('s').defaultPrevented).toBe(true); // ours, but inactive
    expect(press('r').defaultPrevented).toBe(true);
    expect(store.getState().operation).toBe('equalize');
    press('a');
    expect(store.getState().operation).toBe('add');
  });

  it('R9 letters with Ctrl, Cmd or Alt are the browser\'s and change nothing', () => {
    const { store, press } = setup();
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) expect(press('e', init).defaultPrevented).toBe(false);
    expect(store.getState().operation).toBe('add');
  });

  it('R9 keys do nothing while a text field has focus', () => {
    const { store, press } = setup();
    const input = document.body.appendChild(document.createElement('input'));
    const editable = document.body.appendChild(document.createElement('div'));
    editable.contentEditable = 'true';
    Object.defineProperty(editable, 'isContentEditable', { value: true });
    for (const where of [input, editable]) {
      expect(press('e', {}, where).defaultPrevented).toBe(false);
      expect(press('3', {}, where).defaultPrevented).toBe(false);
    }
    expect(store.getState().operation).toBe('add');
  });

  it('R9 a slider or a button having focus does not stop the keys, since they take no letters', () => {
    const { store, press } = setup();
    const slider = document.body.appendChild(document.createElement('input'));
    slider.type = 'range';
    const button = document.body.appendChild(document.createElement('button'));
    expect(press('e', {}, slider).defaultPrevented).toBe(true);
    press('s', {}, button);
    expect(store.getState().operation).toBe('remove');
  });
});

describe('mode keys: while blocked', () => {
  it('R29 nothing happens and nothing is prevented while the blocked check says so (a bake is running)', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    let blocked = true;
    const flashMaterial = vi.fn(async () => undefined);
    const handler = createModeKeyHandler({ store, session, viewport: { flashMaterial }, isBlocked: () => blocked });
    const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
      handler(event);
      return event;
    };
    for (const [key, init] of [['Tab', {}], ['e', {}], ['2', {}], ['z', { ctrlKey: true }]] as const) expect(press(key, init).defaultPrevented).toBe(false);
    expect(store.getState().mode).toBe('brush');
    expect(session.calls).toEqual([]);
    expect(flashMaterial).not.toHaveBeenCalled();
    blocked = false;
    expect(press('Tab').defaultPrevented).toBe(true);
  });
});

describe('mode keys: undo and redo', () => {
  it('R15 Ctrl+Z and Cmd+Z undo; Ctrl+Shift+Z, Cmd+Shift+Z and Ctrl+Y redo; all default-prevented', () => {
    const { session, press } = setup();
    for (const init of [{ ctrlKey: true }, { metaKey: true }]) expect(press('z', init).defaultPrevented).toBe(true);
    expect(session.callsTo('undo')).toHaveLength(2);
    for (const [key, init] of [['Z', { ctrlKey: true, shiftKey: true }], ['Z', { metaKey: true, shiftKey: true }], ['y', { ctrlKey: true }]] as const) expect(press(key, init).defaultPrevented).toBe(true);
    expect(session.callsTo('redo')).toHaveLength(3);
  });

  it('R15 a plain Z, Alt+Ctrl+Z and Cmd+Y do nothing; a held undo key repeats', () => {
    const { session, press } = setup();
    press('z');
    press('z', { ctrlKey: true, altKey: true });
    press('y', { metaKey: true });
    expect(session.calls).toEqual([]);
    press('z', { ctrlKey: true });
    press('z', { ctrlKey: true, repeat: true });
    expect(session.callsTo('undo')).toHaveLength(2);
  });
});

describe('mode keys: 1-6', () => {
  it('R17 a single press of each digit toggles that layer once the 300 ms window has passed, and flashes nothing', () => {
    const { session, flashMaterial, press } = setup();
    for (const [index, key] of ['1', '2', '3', '4', '5', '6'].entries()) {
      expect(press(key).defaultPrevented).toBe(true);
      expect(session.callsTo('setLayerActive')).toHaveLength(index);
      vi.advanceTimersByTime(300);
      expect(session.callsTo('setLayerActive').at(-1)?.args).toEqual([index, true]);
    }
    expect(flashMaterial).not.toHaveBeenCalled();
  });

  it('R16 a double press of each digit flashes that layer\'s coverage material', () => {
    const { session, flashMaterial, flashed, press } = setup();
    for (const [index, key] of ['1', '2', '3', '4', '5', '6'].entries()) {
      vi.advanceTimersByTime(1000); // a pause between keys, so no press pairs with an earlier one
      press(key);
      press(key);
      expect(session.callsTo('layerCoverageMaterial').at(-1)?.args).toEqual([index]);
      expect(flashMaterial).toHaveBeenCalledTimes(index + 1);
    }
    expect(new Set(flashed).size).toBe(6); // a different material for each layer
  });

  it('R16 other digits and modified digits do nothing', () => {
    const { session, flashMaterial, press } = setup();
    press('0');
    press('7');
    press('1', { ctrlKey: true });
    press('1', { altKey: true });
    expect(flashMaterial).not.toHaveBeenCalled();
    expect(session.calls).toEqual([]);
  });

  it('R16 no flash when the engine cannot give the material, and a viewport that rejects does not throw', async () => {
    const { session, flashMaterial, press } = setup();
    session.setSnapshot({ phase: 'rebuilding' });
    press('2');
    press('2');
    expect(flashMaterial).not.toHaveBeenCalled();
    session.setSnapshot({ phase: 'ready' });
    flashMaterial.mockRejectedValueOnce(new Error('lost'));
    vi.advanceTimersByTime(1000);
    press('2');
    expect(() => press('2')).not.toThrow();
    await vi.advanceTimersByTimeAsync(0);
  });

  it('R16 the same key twice within 300 ms flashes the layer and does not toggle it', () => {
    const { store, session, flashMaterial, press } = setup();
    press('3');
    vi.advanceTimersByTime(299);
    press('3');
    vi.advanceTimersByTime(1000);
    expect(flashMaterial).toHaveBeenCalledTimes(1);
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    expect(session.callsTo('setLayerActive')).toHaveLength(0);
  });

  it('R28 a single press while the session rebuilds changes nothing: the engine refuses and the store keeps its flag', () => {
    const { store, session, press } = setup();
    session.setSnapshot({ phase: 'rebuilding' });
    press('3');
    vi.advanceTimersByTime(300);
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    expect(session.getSnapshot().activeLayers[2]).toBe(false);
  });

  it('R17 a pause longer than 300 ms makes the second press a new single press, and a different key does not pair', () => {
    const { store, flashMaterial, press } = setup();
    press('3');
    vi.advanceTimersByTime(301); // toggled on
    press('3');
    vi.advanceTimersByTime(301); // toggled off
    expect(store.getState().activeLayers[2]).toBe(false);
    press('3');
    press('4'); // the held 3 goes through at once
    expect(store.getState().activeLayers[2]).toBe(true);
    vi.advanceTimersByTime(300);
    expect(store.getState().activeLayers[3]).toBe(true);
    expect(flashMaterial).not.toHaveBeenCalled();
  });

  it('R17 after a double press the next press is a new single press', () => {
    const { store, flashMaterial, press } = setup();
    press('1');
    press('1'); // flash
    press('1'); // new single press
    vi.advanceTimersByTime(300);
    expect(flashMaterial).toHaveBeenCalledTimes(1);
    expect(store.getState().activeLayers[0]).toBe(true);
  });

  it('R17 a held key (auto-repeat) is not a double press', () => {
    const { store, flashMaterial, press } = setup();
    press('5');
    press('5', { repeat: true });
    vi.advanceTimersByTime(300);
    expect(flashMaterial).not.toHaveBeenCalled();
    expect(store.getState().activeLayers[4]).toBe(true);
  });

  it('R17 keys that are not ours (Shift, F5) do not end the window', () => {
    const { store, flashMaterial, press } = setup();
    press('2');
    press('Shift');
    press('F5');
    press('2');
    vi.advanceTimersByTime(1000);
    expect(flashMaterial).toHaveBeenCalledTimes(1);
    expect(store.getState().activeLayers[1]).toBe(false);
  });
});

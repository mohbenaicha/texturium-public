// @vitest-environment jsdom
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
  const handler = createModeKeyHandler({ store, session });
  const press = (key: string, init: KeyboardEventInit = {}, target: EventTarget = document.body): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    handler(event);
    return event;
  };
  return { store, session, handler, press };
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
    const detach = attachModeKeys(target, { store, session: createFakeProjectionSession() });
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
    const handler = createModeKeyHandler({ store, session, isBlocked: () => blocked });
    const press = (key: string, init: KeyboardEventInit = {}): KeyboardEvent => {
      const event = new KeyboardEvent('keydown', { key, cancelable: true, ...init });
      handler(event);
      return event;
    };
    for (const [key, init] of [['Tab', {}], ['e', {}], ['2', {}], ['z', { ctrlKey: true }]] as const) expect(press(key, init).defaultPrevented).toBe(false);
    expect(store.getState().mode).toBe('brush');
    expect(session.calls).toEqual([]);
    expect(store.getState().flashRequest).toBeNull();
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
  it('R17 one press of each digit toggles that layer at once, with no timer, and asks for one flash of it', () => {
    const { store, session, press } = setup();
    const requests: number[] = [];
    store.subscribe((state, before) => {
      if (state.flashRequest !== before.flashRequest) requests.push(state.flashRequest?.layer ?? -1);
    });
    for (const [index, key] of ['1', '2', '3', '4', '5', '6'].entries()) {
      expect(press(key).defaultPrevented).toBe(true);
      expect(session.callsTo('setLayerActive').at(-1)?.args).toEqual([index, true]); // before any time has passed
    }
    expect(vi.getTimerCount()).toBe(0);
    expect(store.getState().activeLayers).toEqual([true, true, true, true, true, true]);
    expect(requests).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('R17 a second press of the same key toggles it off again and flashes again', () => {
    const { store, session, press } = setup();
    press('3');
    const first = store.getState().flashRequest;
    press('3');
    expect(store.getState().activeLayers[2]).toBe(false);
    expect(session.callsTo('setLayerActive').map((call) => call.args)).toEqual([[2, true], [2, false]]);
    expect(store.getState().flashRequest?.layer).toBe(2);
    expect(store.getState().flashRequest?.id).toBe((first?.id ?? 0) + 1);
  });

  it('R17 other digits and modified digits do nothing', () => {
    const { store, session, press } = setup();
    press('0');
    press('7');
    press('1', { ctrlKey: true });
    press('1', { altKey: true });
    expect(store.getState().flashRequest).toBeNull();
    expect(session.calls).toEqual([]);
  });

  it('R17 a press the session refuses (it is rebuilding) neither toggles nor flashes', () => {
    const { store, session, press } = setup();
    session.setSnapshot({ phase: 'rebuilding' });
    press('3');
    expect(store.getState().activeLayers).toEqual([false, false, false, false, false, false]);
    expect(store.getState().flashRequest).toBeNull();
    expect(session.getSnapshot().activeLayers[2]).toBe(false);
  });

  it('R17 a held key (auto-repeat) does not toggle and flash again', () => {
    const { store, press } = setup();
    press('5');
    press('5', { repeat: true });
    expect(store.getState().activeLayers[4]).toBe(true);
    expect(store.getState().flashRequest?.id).toBe(1);
  });
});

describe('mode keys in a mask set (mask-mode R5, R2)', () => {
  const maskSetup = () => {
    const parts = setup();
    parts.store.getState().enterSet([false, false, true, false, false, false], 'mask');
    return parts;
  };

  it('mask-mode R5 S and E do nothing; A and R still choose Add and Restore', () => {
    const { store, press } = maskSetup();
    press('r');
    expect(store.getState().operation).toBe('restore');
    press('s');
    press('e');
    expect(store.getState().operation).toBe('restore');
    press('a');
    expect(store.getState().operation).toBe('add');
  });

  it('mask-mode R2 key 3 on the only active layer keeps it active, key 5 moves to layer 5', () => {
    const { store, session, press } = maskSetup();
    press('3');
    expect(store.getState().activeLayers).toEqual([false, false, true, false, false, false]);
    expect(session.callsTo('setLayerActive').at(-1)?.args).toEqual([2, true]);
    press('5');
    expect(store.getState().activeLayers).toEqual([false, false, false, false, true, false]);
  });
});

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createModePointer } from '../../../../src/projection/mode/input/attachModePointer';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createFakeProjectionSession } from '../fakeProjectionSession';
import { createFakeViewportHandle } from '../fakeViewportHandle';
import { createManualClock } from '../manualClock';

interface PressOptions {
  button?: number;
  shiftKey?: boolean;
  altKey?: boolean;
  ctrlKey?: boolean;
}

function setup(options: { blocked?: boolean } = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession();
  const handle = createFakeViewportHandle();
  const clock = createManualClock();
  const onEdited = vi.fn();
  const onError = vi.fn();
  let blocked = options.blocked ?? false;
  const pointer = createModePointer({ store, session, handle, onEdited, onError, clock, isBlocked: () => blocked });
  const detach = pointer.attach(handle.canvasElement);
  attached.push(detach);
  const press = (x: number, y: number, extra: PressOptions = {}): void =>
    void handle.canvasElement.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y, button: 0, buttons: 1, bubbles: true, ...extra }));
  const move = (x: number, y: number): void => void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
  // `buttons` is what is still held after this release (a real pointerup reports it).
  const release = (button = 0, buttons = 0): void => void window.dispatchEvent(new MouseEvent('pointerup', { button, buttons }));
  const stamps = () => session.callsTo('stamp');
  const names = (): string[] => session.calls.map((call) => call.name);
  return { store, session, handle, clock, onEdited, onError, pointer, detach, press, move, release, stamps, names, setBlocked: (value: boolean) => void (blocked = value) };
}

const attached: Array<() => void> = [];
afterEach(() => {
  attached.splice(0).forEach((detach) => detach()); // no router outlives its test on the shared window
  vi.restoreAllMocks();
});

describe('createModePointer: painting in Brush mode', () => {
  it('R10 a left press on the model begins a stroke and stamps at the press', () => {
    const { press, session, stamps } = setup();
    press(100, 100);
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(stamps()).toHaveLength(1);
  });

  it('R25 Ctrl does nothing special in Brush mode: a Ctrl press paints', () => {
    const { press, session, stamps } = setup();
    press(100, 100, { ctrlKey: true });
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(stamps()).toHaveLength(1);
  });

  it('R10 the release ends the stroke (one endStroke) and tells the app', () => {
    const { press, release, session, onEdited } = setup();
    press(100, 100);
    release();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R10 moves are only noted: one pick per animation frame, however many moves arrive', () => {
    const { press, move, clock, handle } = setup();
    press(100, 100);
    const afterPress = handle.pickCount();
    move(110, 100);
    move(120, 100);
    move(130, 100);
    expect(handle.pickCount()).toBe(afterPress);
    expect(clock.isWaiting()).toBe(true);
    clock.frame();
    expect(handle.pickCount()).toBe(afterPress + 1);
  });

  it('R10 the frame samples the latest position, not the first', () => {
    const { press, move, clock, stamps } = setup();
    press(100, 100);
    move(110, 100);
    move(300, 100);
    clock.frame();
    const last = stamps().at(-1)?.args[0] as { point: [number, number, number] };
    expect(last.point[0]).toBeGreaterThan(2.5);
  });

  it('R10 the release first delivers the latest sample, then ends the stroke', () => {
    const { press, move, release, names, stamps } = setup();
    press(100, 100);
    const before = stamps().length;
    move(400, 100);
    release();
    expect(stamps().length).toBeGreaterThan(before);
    expect(names().at(-1)).toBe('endStroke');
  });

  it('R10 a release cancels the waiting frame', () => {
    const { press, move, release, clock } = setup();
    press(100, 100);
    move(200, 100);
    release();
    expect(clock.isWaiting()).toBe(false);
  });

  it('R10 moves after the release do nothing', () => {
    const { press, move, release, clock, session } = setup();
    press(100, 100);
    release();
    const before = session.calls.length;
    move(300, 100);
    clock.frame();
    expect(session.calls.length).toBe(before);
    expect(clock.isWaiting()).toBe(false);
  });

  it('R20 the right and middle buttons are never taken (orbit and pan belong to the viewport)', () => {
    const { press, session } = setup();
    press(100, 100, { button: 2 });
    press(100, 100, { button: 1 });
    expect(session.calls).toHaveLength(0);
  });

  it('R10 a second press while a stroke is open is ignored', () => {
    const { press, session } = setup();
    press(100, 100);
    press(150, 100);
    expect(session.callsTo('beginStroke')).toHaveLength(1);
  });

  it('R15 a press while the session is not ready does nothing', () => {
    const { press, session } = setup();
    session.setSnapshot({ phase: 'rebuilding' });
    press(100, 100);
    expect(session.callsTo('beginStroke')).toHaveLength(0);
  });

  it('R29 a press while input is blocked does nothing', () => {
    const { press, session } = setup({ blocked: true });
    press(100, 100);
    expect(session.callsTo('beginStroke')).toHaveLength(0);
  });

  it('R10 an engine failure goes to onError', () => {
    const { press, session, onError } = setup();
    session.failNext('beginStroke', { code: 'internal', message: 'busy' });
    press(100, 100);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe('createModePointer: brush adjustments in Brush mode', () => {
  it('R23 Shift + drag changes the size without any engine call', () => {
    const { press, move, clock, store, session } = setup();
    const before = store.getState().brush.sizePx;
    press(100, 100, { shiftKey: true });
    move(120, 100);
    clock.frame();
    expect(store.getState().brush.sizePx).toBeGreaterThan(before);
    expect(session.calls).toHaveLength(0);
  });

  it('R23 Alt + horizontal drag changes the softness, strength stays', () => {
    const { press, move, clock, store, session } = setup();
    const before = store.getState().brush;
    press(100, 100, { altKey: true });
    move(30 + 100, 101);
    clock.frame();
    const after = store.getState().brush;
    expect(after.softness).not.toBe(before.softness);
    expect(after.strength).toBe(before.strength);
    expect(session.calls).toHaveLength(0);
  });

  it('R24 Alt + vertical drag changes the strength, softness stays', () => {
    const { press, move, clock, store } = setup();
    const before = store.getState().brush;
    press(100, 100, { altKey: true });
    move(101, 100 - 30);
    clock.frame();
    const after = store.getState().brush;
    expect(after.strength).not.toBe(before.strength);
    expect(after.softness).toBe(before.softness);
  });

  it('R23 the release on an adjustment is not an edit: no onEdited', () => {
    const { press, release, onEdited } = setup();
    press(100, 100, { shiftKey: true });
    release();
    expect(onEdited).not.toHaveBeenCalled();
  });
});

describe('createModePointer: the Layer-mode drag', () => {
  const layerMode = (store: ReturnType<typeof createModeStore>): void => {
    store.getState().toggleMode();
    store.getState().setActiveLayers([true, false, false, false, false, false]);
  };

  it('R11 Ctrl + drag right sends a positive amount, the release closes the drag', () => {
    const { store, press, move, clock, release, session, onEdited } = setup();
    layerMode(store);
    press(100, 100, { ctrlKey: true });
    move(180, 100);
    clock.frame();
    const calls = session.callsTo('applyLayerDrag');
    expect(calls).toHaveLength(1);
    expect((calls[0]?.args[0] as { amount: number }).amount).toBeGreaterThan(0);
    release();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R25 a press in Layer mode without Ctrl does nothing, and a plain press never paints', () => {
    const { store, press, move, clock, session } = setup();
    layerMode(store);
    press(100, 100);
    move(180, 100);
    clock.frame();
    expect(session.calls).toHaveLength(0);
  });

  it('R25 Shift or Alt in Layer mode is not a brush adjustment', () => {
    const { store, press, move, clock, store: modeStore } = setup();
    layerMode(store);
    const before = modeStore.getState().brush;
    press(100, 100, { shiftKey: true });
    move(180, 100);
    clock.frame();
    expect(modeStore.getState().brush).toEqual(before);
  });
});

describe('createModePointer: stroke safety', () => {
  it('R30 window blur closes an open stroke', () => {
    const { press, session, onEdited } = setup();
    press(100, 100);
    window.dispatchEvent(new Event('blur'));
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R30 Escape closes an open stroke and a later release adds nothing', () => {
    const { press, release, session } = setup();
    press(100, 100);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(session.callsTo('endStroke')).toHaveLength(1);
    release();
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R30 Escape closes an open layer drag', () => {
    const { store, press, move, clock, session } = setup();
    store.getState().toggleMode();
    store.getState().setActiveLayers([true, false, false, false, false, false]);
    press(100, 100, { ctrlKey: true });
    move(180, 100);
    clock.frame();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R30 closeOpenStroke() ends a stroke and cancels the waiting frame', () => {
    const { press, move, pointer, clock, session } = setup();
    press(100, 100);
    move(200, 100);
    pointer.closeOpenStroke();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(clock.isWaiting()).toBe(false);
  });

  it('R30 closeOpenStroke() with nothing open does nothing', () => {
    const { pointer, session, onEdited } = setup();
    pointer.closeOpenStroke();
    expect(session.calls).toHaveLength(0);
    expect(onEdited).not.toHaveBeenCalled();
  });

  it('R30 detaching closes an open stroke and removes every listener', () => {
    const { press, move, detach, clock, session, handle } = setup();
    press(100, 100);
    detach();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    const before = session.calls.length;
    handle.canvasElement.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100, button: 0, bubbles: true }));
    move(300, 100);
    window.dispatchEvent(new Event('blur'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(session.calls.length).toBe(before);
    expect(clock.isWaiting()).toBe(false);
  });

  it('R30 pointer cancel ends the gesture like a release', () => {
    const { press, session } = setup();
    press(100, 100);
    window.dispatchEvent(new MouseEvent('pointercancel', { button: 0 }));
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R29 blocking mid-stroke does not strand it: the release still closes it', () => {
    const { press, move, release, clock, session, setBlocked } = setup();
    press(100, 100);
    setBlocked(true);
    move(300, 100);
    clock.frame();
    release();
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R30 a chord (left down, right down, left up, right up) cannot leave the stroke open', () => {
    const { press, release, session } = setup();
    press(100, 100);
    // Browsers send one pointerup, when the last button goes up, and it names that last button (the right one here).
    release(2, 0);
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R20 the right button going up while the left is still held does not end the stroke', () => {
    const { press, release, session } = setup();
    press(100, 100);
    release(2, 1);
    expect(session.callsTo('endStroke')).toHaveLength(0);
  });

  it('R10 closeOpenStroke() delivers the waiting sample before it ends the stroke', () => {
    const { press, move, pointer, stamps } = setup();
    press(100, 100);
    const before = stamps().length;
    move(400, 100);
    pointer.closeOpenStroke();
    expect(stamps().length).toBeGreaterThan(before);
  });

  it('R30 blur drops the waiting sample', () => {
    const { press, move, stamps } = setup();
    press(100, 100);
    const before = stamps().length;
    move(400, 100);
    window.dispatchEvent(new Event('blur'));
    expect(stamps()).toHaveLength(before);
  });

  it('R10 the press takes pointer capture when the browser has it, and a browser without it still works', () => {
    const { handle, session } = setup();
    const capture = vi.fn();
    (handle.canvasElement as unknown as { setPointerCapture: typeof capture }).setPointerCapture = capture;
    const down = new MouseEvent('pointerdown', { clientX: 100, clientY: 100, button: 0, bubbles: true });
    Object.defineProperty(down, 'pointerId', { value: 7 });
    handle.canvasElement.dispatchEvent(down);
    expect(capture).toHaveBeenCalledWith(7);
    expect(session.callsTo('beginStroke')).toHaveLength(1);
  });
});

describe('createModePointer: outside the canvas', () => {
  it('R10 a sample outside the canvas reaches no stamp, and the stroke is still closed by the release', () => {
    const { press, move, clock, release, stamps, session } = setup();
    press(100, 100);
    const before = stamps().length;
    move(900, 100); // the fake canvas spans x 10-810
    clock.frame();
    expect(stamps()).toHaveLength(before);
    release();
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R11 a layer drag sends nothing while the pointer is outside the canvas', () => {
    const { store, press, move, clock, session } = setup();
    store.getState().toggleMode();
    store.getState().setActiveLayers([true, false, false, false, false, false]);
    press(100, 100, { ctrlKey: true });
    move(900, 100);
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(0);
    move(300, 100); // back inside: the movement since the press counts
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(1);
  });

  it('R23 a brush adjustment is not gated by the canvas edge', () => {
    const { press, move, clock, store } = setup();
    const before = store.getState().brush.sizePx;
    press(100, 100, { shiftKey: true });
    move(900, 100);
    clock.frame();
    expect(store.getState().brush.sizePx).toBeGreaterThan(before);
  });
});

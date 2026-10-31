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
  const redraw = vi.fn();
  const pointer = createModePointer({ store, session, handle, onEdited, onError, redraw, clock, isBlocked: () => blocked });
  const detach = pointer.attach(handle.canvasElement);
  attached.push(detach);
  const press = (x: number, y: number, extra: PressOptions = {}): void =>
    void handle.canvasElement.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y, button: 0, buttons: 1, bubbles: true, ...extra }));
  const move = (x: number, y: number): void => void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
  // `buttons` is what is still held after this release (a real pointerup reports it).
  const release = (button = 0, buttons = 0): void => void window.dispatchEvent(new MouseEvent('pointerup', { button, buttons }));
  const stamps = () => session.callsTo('stamp');
  const names = (): string[] => session.calls.map((call) => call.name);
  return { store, session, handle, clock, onEdited, onError, redraw, pointer, detach, press, move, release, stamps, names, setBlocked: (value: boolean) => void (blocked = value) };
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

  it('R10 holding still keeps painting: each frame of a held press adds a build-up stamp at the press point', () => {
    const { press, clock, stamps } = setup();
    press(100, 100);
    expect(stamps()).toHaveLength(1);
    clock.frame(1000); // the first frame has no time before it
    expect(stamps()).toHaveLength(1);
    clock.frame(1016);
    clock.frame(1032);
    expect(stamps()).toHaveLength(3);
    const built = stamps().slice(1).map((call) => call.args[0] as { point: number[]; exposure: number });
    expect(built.map((stamp) => stamp.point)).toEqual([[1, 1, 0], [1, 1, 0]]);
    built.forEach((stamp) => expect(stamp.exposure).toBeCloseTo(0.016 / 0.5, 9));
  });

  it('R10 a frame that placed a path stamp places no build-up stamp', () => {
    const { press, move, clock, stamps } = setup();
    press(100, 100);
    clock.frame(1000);
    move(200, 100);
    clock.frame(1016);
    const exposures = stamps().map((call) => (call.args[0] as { exposure: number }).exposure);
    expect(exposures.length).toBeGreaterThan(2);
    expect(exposures.every((exposure) => exposure === 0.25)).toBe(true);
  });

  it('R10 a frame that moved the pointer less than a stamp spacing still builds up at the new point', () => {
    const { press, move, clock, stamps } = setup();
    press(100, 100);
    clock.frame(1000);
    move(105, 100); // 0.05 of the 0.15 spacing
    clock.frame(1016);
    expect(stamps()).toHaveLength(2);
    expect((stamps()[1]!.args[0] as { point: number[]; exposure: number }).point[0]).toBeCloseTo(1.05, 9);
    expect((stamps()[1]!.args[0] as { exposure: number }).exposure).toBeCloseTo(0.032, 9);
  });

  it('R10 the build-up stamps and the path stamps of a press are one stroke, and the release stops the frames', () => {
    const { press, release, clock, session } = setup();
    press(100, 100);
    clock.frame(1000);
    clock.frame(1016);
    release();
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(clock.isWaiting()).toBe(false);
    const before = session.callsTo('stamp').length;
    clock.frame(1032);
    expect(session.callsTo('stamp')).toHaveLength(before);
  });

  it('R10 a press that never reached the model builds nothing up', () => {
    const { press, clock, session, handle } = setup();
    handle.hitsModel = () => false;
    press(100, 100);
    clock.frame(1000);
    clock.frame(1016);
    expect(session.callsTo('stamp')).toHaveLength(0);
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

describe('createModePointer: brush adjustments in Brush mode (mouse movement, no button)', () => {
  // A pointer move with no button down and the given modifier keys held.
  const hover = (x: number, y: number, modifiers: { shiftKey?: boolean; altKey?: boolean } = {}, buttons = 0): void =>
    void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, buttons, ...modifiers }));

  it('R23 Shift + moving the mouse changes the size without a button and without any engine call', () => {
    const { store, session } = setup();
    const before = store.getState().brush.sizePx;
    hover(100, 100, { shiftKey: true });
    hover(130, 100, { shiftKey: true });
    expect(store.getState().brush.sizePx).toBeGreaterThan(before);
    expect(session.calls).toHaveLength(0);
  });

  it('R23 Shift + moving left makes the brush smaller', () => {
    const { store } = setup();
    const before = store.getState().brush.sizePx;
    hover(100, 100, { shiftKey: true });
    hover(70, 100, { shiftKey: true });
    expect(store.getState().brush.sizePx).toBeLessThan(before);
  });

  it('R23 Alt + horizontal movement changes the softness, strength stays', () => {
    const { store, session } = setup();
    const before = store.getState().brush;
    hover(100, 100, { altKey: true });
    hover(130, 101, { altKey: true });
    const after = store.getState().brush;
    expect(after.softness).not.toBe(before.softness);
    expect(after.strength).toBe(before.strength);
    expect(session.calls).toHaveLength(0);
  });

  it('R24 Alt + vertical movement changes the strength, softness stays', () => {
    const { store } = setup();
    const before = store.getState().brush;
    hover(100, 100, { altKey: true });
    hover(101, 70, { altKey: true });
    const after = store.getState().brush;
    expect(after.strength).not.toBe(before.strength);
    expect(after.softness).toBe(before.softness);
  });

  it('R24 one Alt hold reaches both settings: left/right first, then up/down, with no release in between', () => {
    const { store } = setup();
    const start = store.getState().brush;
    hover(100, 100, { altKey: true });
    hover(130, 101, { altKey: true }); // softness
    const afterSoftness = store.getState().brush;
    expect(afterSoftness.softness).not.toBe(start.softness);
    expect(afterSoftness.strength).toBe(start.strength);
    hover(130, 80, { altKey: true });
    hover(131, 50, { altKey: true }); // strength, with a little left/right in it
    const afterStrength = store.getState().brush;
    expect(afterStrength.strength).not.toBe(start.strength);
    expect(afterStrength.softness).toBeCloseTo(afterSoftness.softness, 10); // the crossing component did not move softness
  });

  it('R24 releasing Alt and pressing it again starts the reading afresh', () => {
    const { store } = setup();
    hover(100, 100, { altKey: true });
    hover(130, 100, { altKey: true }); // locked to horizontal: softness
    hover(130, 100); // Alt released
    hover(130, 100, { altKey: true });
    const strengthBefore = store.getState().brush.strength;
    hover(131, 70, { altKey: true }); // now vertical: strength
    expect(store.getState().brush.strength).not.toBe(strengthBefore);
  });

  it('R23 movement without Shift or Alt changes nothing', () => {
    const { store, session } = setup();
    const before = store.getState().brush;
    hover(100, 100);
    hover(160, 140);
    expect(store.getState().brush).toEqual(before);
    expect(session.calls).toHaveLength(0);
  });

  it('R23 a right-button drag with Shift held (orbiting) does not change the brush', () => {
    const { store } = setup();
    const before = store.getState().brush;
    hover(100, 100, { shiftKey: true }, 2);
    hover(160, 100, { shiftKey: true }, 2);
    expect(store.getState().brush).toEqual(before);
  });

  it('R23 a left press with Shift or Alt held still paints', () => {
    const { press, session, stamps } = setup();
    press(100, 100, { shiftKey: true });
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(stamps()).toHaveLength(1);
  });

  it('R23 while a stroke is open, Shift does not change the size', () => {
    const { press, store, clock } = setup();
    press(100, 100);
    const before = store.getState().brush.sizePx;
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 150, clientY: 100, buttons: 1, shiftKey: true }));
    clock.frame();
    expect(store.getState().brush.sizePx).toBe(before);
  });
});

describe('createModePointer: the Layer-mode drag (Ctrl + moving the mouse, no button)', () => {
  const layerMode = (store: ReturnType<typeof createModeStore>): void => {
    store.getState().toggleMode();
    store.getState().setActiveLayers([true, false, false, false, false, false]);
  };
  // A pointer move with no button down, Ctrl held unless said otherwise.
  const ctrlMove = (x: number, y: number, ctrlKey = true, buttons = 0): void =>
    void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y, buttons, ctrlKey }));
  const releaseCtrl = (): void => void document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true }));

  it('R11 Ctrl held + moving the mouse right sends a positive amount, and releasing Ctrl closes the drag as one entry', () => {
    const { store, clock, session, onEdited } = setup();
    layerMode(store);
    ctrlMove(100, 100);
    ctrlMove(180, 100);
    clock.frame();
    const calls = session.callsTo('applyLayerDrag');
    expect(calls).toHaveLength(1);
    expect((calls[0]?.args[0] as { amount: number }).amount).toBeGreaterThan(0);
    expect(session.callsTo('endStroke')).toHaveLength(0);
    releaseCtrl();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R11 moving left sends a negative amount', () => {
    const { store, clock, session } = setup();
    layerMode(store);
    ctrlMove(300, 100);
    ctrlMove(220, 100);
    clock.frame();
    expect((session.callsTo('applyLayerDrag')[0]?.args[0] as { amount: number }).amount).toBeLessThan(0);
  });

  it('R25 a left press in Layer mode does nothing, with or without Ctrl, and never paints', () => {
    const { store, press, move, clock, session } = setup();
    layerMode(store);
    press(100, 100);
    move(180, 100);
    clock.frame();
    press(100, 100, { ctrlKey: true });
    expect(session.calls).toHaveLength(0);
  });

  it('R25 moving without Ctrl does nothing in Layer mode, and Ctrl + moving does nothing in Brush mode', () => {
    const { store, clock, session } = setup();
    ctrlMove(100, 100); // Brush mode
    ctrlMove(180, 100);
    clock.frame();
    layerMode(store);
    ctrlMove(100, 100, false);
    ctrlMove(180, 100, false);
    clock.frame();
    expect(session.calls).toHaveLength(0);
  });

  it('R25 Shift or Alt in Layer mode is not a brush adjustment', () => {
    const { store, press, move, clock, store: modeStore } = setup();
    layerMode(store);
    const before = modeStore.getState().brush;
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 100, buttons: 0, shiftKey: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 180, clientY: 100, buttons: 0, shiftKey: true }));
    press(100, 100, { shiftKey: true });
    move(180, 100);
    clock.frame();
    expect(modeStore.getState().brush).toEqual(before);
  });

  it('R11 a move that reports Ctrl up closes the drag too (the key-up may have gone to another window)', () => {
    const { store, clock, session } = setup();
    layerMode(store);
    ctrlMove(100, 100);
    ctrlMove(180, 100);
    clock.frame();
    ctrlMove(200, 100, false);
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R25 another key pressed while Ctrl is held ends the drag, and moving with Ctrl still held does not restart it', () => {
    const { store, clock, session } = setup();
    layerMode(store);
    ctrlMove(100, 100);
    ctrlMove(180, 100);
    clock.frame();
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true })); // Ctrl+Z
    expect(session.callsTo('endStroke')).toHaveLength(1);
    ctrlMove(250, 100);
    ctrlMove(300, 100);
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(1);
    ctrlMove(300, 100, false); // Ctrl let go: the next Ctrl + move starts a new drag
    ctrlMove(100, 100);
    ctrlMove(150, 100);
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(2);
  });

  it('R25 a drag starts only over the canvas', () => {
    const { store, clock, session } = setup();
    layerMode(store);
    ctrlMove(900, 100); // the fake canvas spans x 10-810
    ctrlMove(950, 100);
    clock.frame();
    expect(session.calls).toHaveLength(0);
    ctrlMove(300, 100);
    ctrlMove(360, 100);
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(1);
  });

  it('R11 a drag sends nothing while the pointer is outside the canvas, and counts the movement since it left on coming back', () => {
    const { store, clock, session } = setup();
    layerMode(store);
    ctrlMove(100, 100);
    ctrlMove(900, 100);
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(0);
    ctrlMove(300, 100);
    clock.frame();
    expect(session.callsTo('applyLayerDrag')).toHaveLength(1);
  });

  it('R11 a drag asks for a redraw on every delivered sample', () => {
    const { store, clock, redraw } = setup();
    layerMode(store);
    ctrlMove(100, 100);
    ctrlMove(300, 100);
    clock.frame();
    expect(redraw).toHaveBeenCalledTimes(1);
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
    const { store, clock, session } = setup();
    store.getState().toggleMode();
    store.getState().setActiveLayers([true, false, false, false, false, false]);
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 100, clientY: 100, buttons: 0, ctrlKey: true }));
    window.dispatchEvent(new MouseEvent('pointermove', { clientX: 180, clientY: 100, buttons: 0, ctrlKey: true }));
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
  it('R10 every stamp the pointer sends is followed by a redraw request, so the stroke shows while it is being painted', () => {
    const { press, move, clock, redraw, stamps } = setup();
    press(100, 100);
    expect(redraw).toHaveBeenCalledTimes(1); // the first stamp
    for (const x of [200, 300, 400]) {
      move(x, 100);
      clock.frame();
    }
    expect(stamps().length).toBeGreaterThan(3);
    expect(redraw).toHaveBeenCalledTimes(4); // one per frame that delivered a sample, not one per stamp
  });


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

  it('R23 a brush adjustment is not gated by the canvas edge', () => {
    const { store } = setup();
    const before = store.getState().brush.sizePx;
    const shiftMove = (x: number): void => void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: 100, shiftKey: true }));
    shiftMove(100);
    shiftMove(900); // the fake canvas spans x 10-810
    expect(store.getState().brush.sizePx).toBeGreaterThan(before);
  });
});

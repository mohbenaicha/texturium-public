// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BakeResult } from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionModeView } from '../../../../src/projection/mode/ui/ProjectionModeView';
import type { LayerViewSnapshot } from '../../../../src/projection/mode/ui/ProjectionsTab';
import { createFakeProjectionSession } from '../fakeProjectionSession';
import { createFakeViewport } from '../fakeViewport';
import { createManualClock } from '../manualClock';

afterEach(cleanup);

const CORE = [
  { x: 0, y: 0, z: -1 },
  { x: -1, y: 0, z: 0 },
  { x: 0, y: 0, z: 1 },
  { x: 1, y: 0, z: 0 },
  { x: 0, y: -1, z: 0 },
  { x: 0, y: 1, z: 0 },
];
const LAYERS: LayerViewSnapshot[] = CORE.map((viewDirection) => ({ pictureUrl: null, viewDirection }));
const BAKED = { ok: true, value: {} as BakeResult } as const;

function setup() {
  const store = createModeStore();
  const session = createFakeProjectionSession();
  const viewport = createFakeViewport();
  const clock = createManualClock();
  const onEdited = vi.fn();
  const onExit = vi.fn(() => Promise.resolve());
  const onBake = vi.fn<(result: BakeResult) => Promise<void>>(() => Promise.resolve());
  const onError = vi.fn();
  const element = (s = session, v = viewport) => (
    <ProjectionModeView session={s} viewport={v} layers={LAYERS} bakeSizePx={2048} store={store} clock={clock} onEdited={onEdited} onExit={onExit} onBake={onBake} onError={onError} />
  );
  const view = render(element());
  const canvas = viewport.handle.canvasElement;
  const press = (x: number, y: number, extra: { ctrlKey?: boolean } = {}): void =>
    void act(() => void canvas.dispatchEvent(new MouseEvent('pointerdown', { clientX: x, clientY: y, button: 0, bubbles: true, ...extra })));
  const move = (x: number, y: number): void => void act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y })));
  const release = (): void => void act(() => void window.dispatchEvent(new MouseEvent('pointerup', { button: 0 })));
  const frame = (): void => void act(() => clock.frame());
  const key = (init: KeyboardEventInit): void => void act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
  const button = (name: string): HTMLElement => screen.getByRole('button', { name });
  return { store, session, viewport, clock, onEdited, onExit, onBake, onError, element, press, move, release, frame, key, button, ...view };
}

describe('ProjectionModeView: entry', () => {
  it('custom-cameras R24 the badges are named by the layers of the set', () => {
    const viewport = createFakeViewport();
    const layers = LAYERS.map((layer, i) => ({ ...layer, name: i < 2 ? `Camera ${i + 1}` : 'Unused' }));
    const session = createFakeProjectionSession({ enabledLayers: [true, true, false, false, false, false] });
    render(<ProjectionModeView session={session} viewport={viewport} layers={layers} bakeSizePx={512} store={createModeStore()} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} />);
    expect(screen.getByRole('button', { name: '1 Camera 1' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '2 Camera 2' })).toBeTruthy();
  });

  it('R27 on mount only the layer closest to the orbit camera is active, in the store and in the session', () => {
    const { store, session } = setup(); // the fake camera looks down -z: layer 1
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
    expect(session.getSnapshot().activeLayers).toEqual([true, false, false, false, false, false]);
  });

  it('R27 a camera looking along +x enters with the layer facing it', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    const viewport = createFakeViewport();
    viewport.lookFrom(-5, 0, 0); // looks along +x: layer 4
    render(<ProjectionModeView session={session} viewport={viewport} layers={LAYERS} bakeSizePx={512} store={store} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} />);
    expect(store.getState().activeLayers).toEqual([false, false, false, true, false, false]);
  });

  it('R4 entering the set again starts from the closest layer only, whatever was active when the mode was left', () => {
    const { store, unmount, element } = setup();
    act(() => store.getState().setActiveLayers([true, true, true, true, true, true]));
    unmount();
    render(element());
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
  });

  it('R4 a new session for another set re-enters', () => {
    const { store, rerender, element } = setup();
    act(() => store.getState().setActiveLayers([true, true, true, true, true, true]));
    rerender(element(createFakeProjectionSession()));
    expect(store.getState().activeLayers).toEqual([true, false, false, false, false, false]);
  });

  it('R30 a stroke open when the session is replaced ends on the old session and reports nothing to the app', () => {
    const { press, session, rerender, onEdited, store, viewport, clock } = setup();
    press(100, 100);
    const nextEdited = vi.fn();
    const next = createFakeProjectionSession();
    rerender(
      <ProjectionModeView session={next} viewport={viewport} layers={LAYERS} bakeSizePx={2048} store={store} clock={clock} onEdited={nextEdited} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} />,
    );
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).not.toHaveBeenCalled();
    expect(nextEdited).not.toHaveBeenCalled();
  });

  it('R27 a failed entry goes to onError', () => {
    const store = createModeStore();
    const session = createFakeProjectionSession();
    session.failNext('setLayerActive', { code: 'internal', message: 'no' });
    const onError = vi.fn();
    render(<ProjectionModeView session={session} viewport={createFakeViewport()} layers={LAYERS} bakeSizePx={512} store={store} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={onError} />);
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('R7 shows the toolbar and the six badges, and nothing else numbered 1 to 6 (R18: no second chip strip)', () => {
    setup();
    expect(screen.getByRole('toolbar', { name: 'Projection tools' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^[1-6] / })).toHaveLength(6);
    expect(screen.queryByTestId('accent-overlay')).toBeNull();
    expect(document.querySelectorAll('.accent-overlay')).toHaveLength(0);
  });
});

describe('ProjectionModeView: display and listeners', () => {
  it('R26 the viewport shows the session display material while mounted and nothing after', () => {
    const { session, viewport, unmount } = setup();
    expect(viewport.projectionMaterials.at(-1)).toBe(session.normalMaterial);
    act(() => void session.setDebugProjection(true));
    expect(viewport.projectionMaterials.at(-1)).toBe(session.debugMaterial);
    unmount();
    expect(viewport.projectionMaterials.at(-1)).toBeNull();
  });

  it('R30 unmounting leaves no listener on the session, the camera or the document', () => {
    const { session, viewport, unmount } = setup();
    unmount();
    expect(session.listenerCount('state-changed')).toBe(0);
    expect(viewport.handle.cameraListenerCount()).toBe(0);
    const before = session.calls.length;
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    viewport.handle.canvasElement.dispatchEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100, button: 0, bubbles: true }));
    expect(session.calls.length).toBe(before);
  });

  it('R23 the Alt-key release is default-prevented while mounted and left alone after', () => {
    const { unmount } = setup();
    const up = new KeyboardEvent('keyup', { key: 'Alt', bubbles: true, cancelable: true });
    document.body.dispatchEvent(up);
    expect(up.defaultPrevented).toBe(true);
    unmount();
    const later = new KeyboardEvent('keyup', { key: 'Alt', bubbles: true, cancelable: true });
    document.body.dispatchEvent(later);
    expect(later.defaultPrevented).toBe(false);
  });
});

describe('ProjectionModeView: keys and pointer', () => {
  it('R5 Tab flips the mode', () => {
    const { store, key } = setup();
    key({ key: 'Tab' });
    expect(store.getState().mode).toBe('layer');
  });

  it('R15 Ctrl+Z undoes', () => {
    const { session, key } = setup();
    key({ key: 'z', ctrlKey: true });
    expect(session.callsTo('undo')).toHaveLength(1);
  });

  it('R10 a press on the canvas paints; the release ends the stroke and tells the app', () => {
    const { press, release, session, onEdited } = setup();
    press(100, 100);
    release();
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R10 pointer moves reach the engine once per frame', () => {
    const { press, move, frame, release, viewport } = setup();
    press(100, 100);
    const picks = viewport.handle.pickCount();
    move(110, 100);
    move(120, 100);
    expect(viewport.handle.pickCount()).toBe(picks);
    frame();
    expect(viewport.handle.pickCount()).toBe(picks + 1);
    release();
  });

  it('R11 Layer mode: Ctrl held + moving right (no button) sends a positive amount', () => {
    const { store, frame, session } = setup();
    act(() => store.getState().toggleMode());
    const ctrlMove = (x: number): void =>
      void act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: 100, buttons: 0, ctrlKey: true })));
    ctrlMove(100);
    ctrlMove(180);
    frame();
    act(() => void document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Control', bubbles: true })));
    const drags = session.callsTo('applyLayerDrag');
    expect(drags).toHaveLength(1);
    expect((drags[0]?.args[0] as { amount: number }).amount).toBeGreaterThan(0);
  });

  it('R30 unmounting during a stroke closes it', () => {
    const { press, unmount, session, onEdited } = setup();
    press(100, 100);
    unmount();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R30 Escape closes an open stroke and does not leave the mode', () => {
    const { press, key, session, onExit } = setup();
    press(100, 100);
    key({ key: 'Escape' });
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onExit).not.toHaveBeenCalled();
  });

  it('R28 a stroke open when the session starts rebuilding is closed', () => {
    const { press, session, onEdited } = setup();
    press(100, 100);
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectionModeView: flash requests', () => {
  it('R19 a flash request in the store flashes that layer in the viewport, once per request', () => {
    const { store, session, viewport } = setup();
    const flash = viewport.flashMaterial as ReturnType<typeof vi.fn>;
    expect(flash).not.toHaveBeenCalled();
    act(() => store.getState().requestFlash(4));
    expect(session.callsTo('layerCoverageMaterial').map((call) => call.args)).toEqual([[4]]);
    expect(flash).toHaveBeenCalledTimes(1);
    act(() => store.getState().requestFlash(4));
    expect(flash).toHaveBeenCalledTimes(2);
  });

  it('R16 R17 R19 one key press, one badge click and one row-style press each toggle at once and flash that layer exactly once', () => {
    const { store, session, viewport, key, button } = setup();
    const flash = viewport.flashMaterial as ReturnType<typeof vi.fn>;
    key({ key: '3' });
    expect(store.getState().activeLayers[2]).toBe(true); // no waiting
    expect(flash).toHaveBeenCalledTimes(1);
    fireEvent.click(button('4 Left'));
    expect(store.getState().activeLayers[3]).toBe(true);
    expect(flash).toHaveBeenCalledTimes(2);
    fireEvent.click(button('4 Left')); // off again: flashes again
    expect(store.getState().activeLayers[3]).toBe(false);
    expect(flash).toHaveBeenCalledTimes(3);
    expect(session.callsTo('layerCoverageMaterial').map((call) => call.args)).toEqual([[2], [3], [3]]);
  });

  it('R17 a press the session refuses flashes nothing', () => {
    const { session, viewport, key } = setup();
    const flash = viewport.flashMaterial as ReturnType<typeof vi.fn>;
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    key({ key: '3' });
    expect(flash).not.toHaveBeenCalled();
  });
});

describe('ProjectionModeView: after a rebuild or a bake', () => {
  it('R28 when the phase returns to ready the six active flags are pushed to the session again', () => {
    const { store, session } = setup();
    act(() => store.getState().setActiveLayers([false, true, false, true, false, false]));
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    const before = session.callsTo('setLayerActive').length;
    act(() => session.setSnapshot({ phase: 'ready' }));
    const pushed = session.callsTo('setLayerActive').slice(before).map((call) => call.args);
    expect(pushed).toEqual([
      [0, false],
      [1, true],
      [2, false],
      [3, true],
      [4, false],
      [5, false],
    ]);
  });

  it('R28 nothing is pushed when the phase was never away from ready', () => {
    const { session } = setup();
    const before = session.callsTo('setLayerActive').length;
    act(() => session.setSnapshot({ memoryMiB: 5 }));
    expect(session.callsTo('setLayerActive')).toHaveLength(before);
  });

  it('R29 keys and presses do nothing while a bake runs, and work again afterwards', async () => {
    const { session, key, press, release, button, onBake } = setup();
    fireEvent.click(button('Bake'));
    expect(session.getSnapshot().phase).toBe('baking');
    key({ key: 'z', ctrlKey: true });
    press(100, 100);
    expect(session.callsTo('undo')).toHaveLength(0);
    expect(session.callsTo('beginStroke')).toHaveLength(0);
    await act(async () => session.finishBake(BAKED));
    expect(onBake).toHaveBeenCalledTimes(1);
    key({ key: 'z', ctrlKey: true });
    press(100, 100);
    release();
    expect(session.callsTo('undo')).toHaveLength(1);
    expect(session.callsTo('beginStroke')).toHaveLength(1);
  });

  it('R29 input is blocked from the click on Bake, before the session announces the baking phase', async () => {
    const { session, key, press, button, onBake } = setup();
    let finish: (result: typeof BAKED) => void = () => undefined;
    session.bake = () => new Promise((resolve) => void (finish = resolve)); // the real session announces `baking` one frame later
    fireEvent.click(button('Bake'));
    expect(session.getSnapshot().phase).toBe('ready');
    key({ key: 'z', ctrlKey: true });
    press(100, 100);
    expect(session.callsTo('undo')).toHaveLength(0);
    expect(session.callsTo('beginStroke')).toHaveLength(0);
    await act(async () => finish(BAKED));
    expect(onBake).toHaveBeenCalledTimes(1);
    key({ key: 'z', ctrlKey: true });
    expect(session.callsTo('undo')).toHaveLength(1);
  });

  it('R30 while the app is leaving for another view (inputLocked) keys, presses, Reset and the toolbar do nothing, and they work again when it is unlocked', () => {
    const { session, store, viewport, clock, key, press, button, rerender } = setup();
    const locked = (inputLocked: boolean) =>
      rerender(<ProjectionModeView session={session} viewport={viewport} layers={LAYERS} bakeSizePx={2048} store={store} clock={clock} inputLocked={inputLocked} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} />);
    locked(true);
    key({ key: 'z', ctrlKey: true });
    press(100, 100);
    expect(session.callsTo('undo')).toHaveLength(0);
    expect(session.callsTo('beginStroke')).toHaveLength(0);
    for (const name of ['Reset', 'Exit', 'Bake']) expect(button(name)).toHaveProperty('disabled', true);
    locked(false);
    key({ key: 'z', ctrlKey: true });
    expect(session.callsTo('undo')).toHaveLength(1);
  });

  it('R29 a failed bake unblocks input', async () => {
    const { session, key, button } = setup();
    session.failNext('bake', { code: 'internal', message: 'no' });
    await act(async () => void fireEvent.click(button('Bake')));
    key({ key: 'z', ctrlKey: true });
    expect(session.callsTo('undo')).toHaveLength(1);
  });

  it('R30 keys and presses do nothing from the click on Exit until the app is done', async () => {
    const { session, key, press, button, onExit } = setup();
    let finish: () => void = () => undefined;
    onExit.mockImplementationOnce(() => new Promise<void>((resolve) => void (finish = resolve)));
    fireEvent.click(button('Exit'));
    key({ key: 'z', ctrlKey: true });
    press(100, 100);
    expect(session.callsTo('undo')).toHaveLength(0);
    expect(session.callsTo('beginStroke')).toHaveLength(0);
    await act(async () => finish());
    key({ key: 'z', ctrlKey: true });
    expect(session.callsTo('undo')).toHaveLength(1);
  });

  it('R30 the layer badges are off while Exit is being handled', async () => {
    const { button, onExit } = setup();
    let finish: () => void = () => undefined;
    onExit.mockImplementationOnce(() => new Promise<void>((resolve) => void (finish = resolve)));
    fireEvent.click(button('Exit'));
    expect((screen.getAllByRole('button', { name: /^1 / })[0] as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish());
    expect((screen.getAllByRole('button', { name: /^1 / })[0] as HTMLButtonElement).disabled).toBe(false);
  });

  it('R3 a failed bake goes to onError and onBake is not called', async () => {
    const { session, button, onBake, onError } = setup();
    session.failNext('bake', { code: 'internal', message: 'no' });
    await act(async () => void fireEvent.click(button('Bake')));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onBake).not.toHaveBeenCalled();
  });

  it('TestR5_upscale_the_step_before_a_bake_is_the_toolbars', async () => {
    const prepareBake = vi.fn(async () => null);
    const session = createFakeProjectionSession();
    render(<ProjectionModeView session={session} viewport={createFakeViewport()} layers={LAYERS} bakeSizePx={512} store={createModeStore()} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} prepareBake={prepareBake} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Bake' })));
    expect(prepareBake).toHaveBeenCalledOnce();
    expect(session.callsTo('bake')).toHaveLength(0);
  });

  it('TestR29_the_wait_for_paint_before_a_bake_is_the_toolbars', async () => {
    const waitForPaint = vi.fn(() => new Promise<void>(() => undefined));
    const session = createFakeProjectionSession();
    render(<ProjectionModeView session={session} viewport={createFakeViewport()} layers={LAYERS} bakeSizePx={512} store={createModeStore()} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} waitForPaint={waitForPaint} />);
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Bake' })));
    expect(waitForPaint).toHaveBeenCalledOnce();
    expect(session.callsTo('bake')).toHaveLength(0);
  });

  it('R2 Exit calls onExit once', async () => {
    const { button, onExit } = setup();
    await act(async () => void fireEvent.click(button('Exit')));
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectionModeView: a layer without an image (custom R22)', () => {
  const NO_FIRST = [false, true, true, true, true, true];

  function setupWithoutFirstLayer() {
    const store = createModeStore();
    const session = createFakeProjectionSession({ enabledLayers: NO_FIRST });
    const viewport = createFakeViewport();
    render(<ProjectionModeView session={session} viewport={viewport} layers={LAYERS} bakeSizePx={512} store={store} onEdited={vi.fn()} onExit={vi.fn()} onBake={vi.fn()} onError={vi.fn()} />);
    const key = (init: KeyboardEventInit): void => void act(() => void document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })));
    return { store, session, key };
  }

  it('custom R22 entering activates the closest layer that has an image, never the one that has none', () => {
    const { store, session } = setupWithoutFirstLayer(); // the fake camera looks down -z: layer 0 would be the closest
    const active = store.getState().activeLayers;
    expect(active[0]).toBe(false);
    expect(active.filter(Boolean)).toHaveLength(1);
    expect(session.callsTo('setLayerActive').some((call) => call.args[0] === 0)).toBe(false);
  });

  it('custom R22 the key of that layer does nothing, and the key of another layer still works', () => {
    const { store, session, key } = setupWithoutFirstLayer();
    const before = [...store.getState().activeLayers];
    key({ key: '1' });
    expect(store.getState().activeLayers).toEqual(before);
    expect(session.getSnapshot().activeLayers[0]).toBe(false);
    key({ key: '6' });
    expect(store.getState().activeLayers[5]).toBe(!before[5]);
  });

  it('custom R22 after a rebuild the active flags are pushed for the layers that have an image only', () => {
    const { store, session } = setupWithoutFirstLayer();
    act(() => store.getState().setActiveLayers([false, true, false, true, false, false]));
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    const before = session.callsTo('setLayerActive').length;
    act(() => session.setSnapshot({ phase: 'ready' }));
    const pushed = session.callsTo('setLayerActive').slice(before).map((call) => call.args[0]);
    expect(pushed).toEqual([1, 2, 3, 4, 5]);
  });
});

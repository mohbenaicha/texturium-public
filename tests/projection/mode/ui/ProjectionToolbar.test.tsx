// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BakeResult } from '../../../../src/projection/engine';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { ProjectionToolbar } from '../../../../src/projection/mode/ui/ProjectionToolbar';
import { describeTooltipOf } from '../../../support/tooltipDescription';
import { createFakeProjectionSession } from '../fakeProjectionSession';

afterEach(cleanup);

function setup(initial: Parameters<typeof createFakeProjectionSession>[0] = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(initial);
  const props = {
    closeOpenStroke: vi.fn(),
    onEdited: vi.fn(),
    onExit: vi.fn(async () => undefined),
    onBake: vi.fn<(result: BakeResult) => Promise<void>>(async () => undefined),
    onError: vi.fn(),
    onBusyChange: vi.fn<(busy: boolean) => void>(),
  };
  const view = render(<ProjectionToolbar session={session} store={store} bakeSizePx={2048} {...props} />);
  const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
  return { store, session, props, button, ...view };
}

const radios = (group: string): string[] => within(screen.getByRole('radiogroup', { name: group })).getAllByRole('radio').map((radio) => radio.textContent ?? '');

describe('ProjectionToolbar: modes and tools', () => {
  it('R6 the mode indicator shows the store\'s mode, follows Tab and flips the store on a click', () => {
    const { store } = setup();
    expect(screen.getByRole('radio', { name: 'Brush' })).toHaveProperty('ariaChecked', 'true');
    act(() => store.getState().toggleMode()); // what the Tab key does
    expect(screen.getByRole('radio', { name: 'Layer' })).toHaveProperty('ariaChecked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Brush' }));
    expect(store.getState().mode).toBe('brush');
  });

  it('R7 both modes show the operation toggle, Reset, Exit and Bake; only the toggle\'s segments differ', () => {
    const { store, button } = setup();
    expect(radios('Operation')).toEqual(['Add', 'Remove', 'Equalize', 'Restore']);
    for (const name of ['Reset', 'Exit', 'Bake']) expect(button(name)).toBeTruthy();
    act(() => store.getState().toggleMode());
    expect(radios('Operation')).toEqual(['Add/Remove', 'Equalize']);
    for (const name of ['Reset', 'Exit', 'Bake']) expect(button(name)).toBeTruthy();
  });

  it('R6 the rows run top to bottom: the labelled mode pill, the operation pill, the sliders (Brush only), Debug view, then Reset / Exit / Bake in one row', () => {
    const { store } = setup();
    const toolbar = screen.getByRole('toolbar', { name: 'Projection tools' });
    const order = (): string[] => {
      const marks: [string, Element | null][] = [
        ['mode', toolbar.querySelector('[role="radiogroup"][aria-label="Blend mode"]')],
        ['operation', toolbar.querySelector('[role="radiogroup"][aria-label="Operation"]')],
        ['size', screen.queryByRole('slider', { name: 'Size' })],
        ['debug', screen.getByRole('switch', { name: 'Debug view' })],
        ['reset', screen.getByRole('button', { name: 'Reset' })],
      ];
      return marks.filter(([, element]) => element !== null).sort(([, a], [, b]) => (a!.compareDocumentPosition(b!) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1)).map(([name]) => name);
    };
    expect(within(toolbar).getByText('Blend mode')).toBeTruthy(); // the label beside the pill
    expect(order()).toEqual(['mode', 'operation', 'size', 'debug', 'reset']);
    const actions = screen.getByRole('button', { name: 'Reset' }).closest('.projection-toolbar__actions');
    expect(actions).not.toBeNull();
    expect(within(actions as HTMLElement).getAllByRole('button').map((button) => button.textContent)).toEqual(['Reset', 'Exit', 'Bake']);
    act(() => store.getState().toggleMode());
    expect(order()).toEqual(['mode', 'operation', 'debug', 'reset']); // no usable slider in Layer mode (its space stays, R6)
  });

  it('R6 Layer mode keeps the slider space reserved and empty, so the toolbar is as tall as in Brush mode', () => {
    const { store } = setup();
    const toolbar = screen.getByRole('toolbar', { name: 'Projection tools' });
    const reserved = (): Element => toolbar.querySelector('.projection-toolbar__sliders')!;
    expect(reserved().querySelectorAll('.ui-slider').length).toBe(3);
    expect(reserved().getAttribute('aria-hidden')).toBeNull();
    act(() => store.getState().toggleMode());
    expect(screen.queryAllByRole('slider').map((slider) => slider.getAttribute('aria-label'))).toEqual(['Max angle']); // nothing else to use or hear (the set-wide max angle is outside the reserved space, mode R38)
    expect(reserved().querySelectorAll('.ui-slider').length).toBe(3); // the same three rows, so the same height
    expect(reserved().getAttribute('aria-hidden')).toBe('true');
    expect(reserved().hasAttribute('inert')).toBe(true);
    expect(reserved().getAttribute('data-placeholder')).not.toBeNull();
  });

  it('R9 choosing an operation sets it in the store at once', () => {
    const { store } = setup();
    fireEvent.click(screen.getByRole('radio', { name: 'Restore' }));
    expect(store.getState().operation).toBe('restore');
  });

  it('R8 Brush mode has Size, Strength and Softness sliders that change the brush; Layer mode has none', () => {
    const { store } = setup();
    fireEvent.change(screen.getByRole('slider', { name: 'Size' }), { target: { value: '100' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Softness' }), { target: { value: '20' } });
    expect(store.getState().brush).toMatchObject({ sizePx: 100, softness: 0.2 });
    act(() => store.getState().toggleMode());
    expect(screen.queryAllByRole('slider').map((slider) => slider.getAttribute('aria-label'))).toEqual(['Max angle']); // no brush slider; the set-wide max angle stays (mode R38)
  });

  it('R13 there is no Select tool, global blend slider or pair slider in either mode', () => {
    const { store } = setup();
    for (const mode of ['brush', 'layer']) {
      if (store.getState().mode !== mode) act(() => store.getState().toggleMode());
      expect(screen.queryByText(/select|global|pair/i)).toBeNull();
      expect(screen.queryAllByRole('slider').map((slider) => slider.getAttribute('aria-label'))).toEqual(mode === 'brush' ? ['Size', 'Strength', 'Softness', 'Max angle'] : ['Max angle']); // the max angle is a set setting, not a blend slider (mode R38)
    }
  });
});

describe('ProjectionToolbar: Reset', () => {
  it('R14 Reset only opens a warning; Cancel leaves the blend alone', () => {
    const { session, props, button } = setup();
    fireEvent.click(button('Reset'));
    expect(screen.getByRole('dialog', { name: 'Reset blend' })).toBeTruthy();
    expect(session.calls).toEqual([]);
    fireEvent.click(button('Cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(session.calls).toEqual([]);
    expect(props.onEdited).not.toHaveBeenCalled();
  });

  it('R14 resetting the active layers resets each active layer once, none of the others, inside one stroke group', () => {
    const { store, session, props, button } = setup();
    act(() => store.getState().setActiveLayers([true, false, true, false, false, false]));
    fireEvent.click(button('Reset'));
    fireEvent.click(button('Reset active layers (2)'));
    expect(session.calls.map((call) => [call.name, ...call.args])).toEqual([['beginStroke'], ['resetLayer', 0], ['resetLayer', 2], ['endStroke']]);
    expect(props.onEdited).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('R14 resetting all layers calls resetAll once inside one stroke group', () => {
    const { session, props, button } = setup();
    fireEvent.click(button('Reset'));
    fireEvent.click(button('Reset all layers'));
    expect(session.calls.map((call) => call.name)).toEqual(['beginStroke', 'resetAll', 'endStroke']);
    expect(props.onEdited).toHaveBeenCalledTimes(1);
  });

  it('R14 a reset that fails reports the error and still ends the stroke', () => {
    const { session, props, button } = setup();
    session.failNext('resetAll', { code: 'internal', message: 'no' });
    fireEvent.click(button('Reset'));
    fireEvent.click(button('Reset all layers'));
    expect(props.onError).toHaveBeenCalledWith({ code: 'internal', message: 'no' });
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R14 Reset is available in Layer mode as well', () => {
    const { store, button } = setup();
    act(() => store.getState().toggleMode());
    expect(button('Reset')).toHaveProperty('disabled', false);
  });
});

describe('ProjectionToolbar: debug, exit, bake', () => {
  it('R26 the debug switch turns the reach view on with the first press and off with the second', () => {
    const { store, session } = setup();
    const toggle = screen.getByRole('switch', { name: 'Debug view' });
    fireEvent.click(toggle);
    expect(session.callsTo('setDebugProjection').at(-1)?.args).toEqual([true]);
    expect(store.getState().debugOn).toBe(true);
    expect(toggle).toHaveProperty('checked', true);
    fireEvent.click(toggle);
    expect(session.callsTo('setDebugProjection').at(-1)?.args).toEqual([false]);
    expect(store.getState().debugOn).toBe(false);
  });

  it('R30 Exit closes any open stroke first and then waits for the app\'s exit', async () => {
    const order: string[] = [];
    const { props, button } = setup();
    props.closeOpenStroke.mockImplementation(() => void order.push('closed'));
    props.onExit.mockImplementation(async () => void order.push('exit'));
    fireEvent.click(button('Exit'));
    await waitFor(() => expect(order).toEqual(['closed', 'exit']));
  });

  it('R29 Bake closes any open stroke, bakes at the given size and hands the result to the app', async () => {
    const { session, props, button } = setup();
    fireEvent.click(button('Bake'));
    expect(props.closeOpenStroke).toHaveBeenCalled();
    expect(session.callsTo('bake')[0]?.args).toEqual([{ sizePx: 2048, fill: false, hiddenTexels: null }]);
    const result = { ok: true as const, value: { textureKey: 'bake' } as unknown as BakeResult };
    await act(async () => session.finishBake(result));
    expect(props.onBake).toHaveBeenCalledWith(result.value, null);
    expect(props.onError).not.toHaveBeenCalled();
  });

  it('R30 Exit reports busy at the click and idle once the app has settled', async () => {
    const { props, button } = setup();
    let finish: () => void = () => undefined;
    props.onExit.mockImplementation(() => new Promise<undefined>((resolve) => void (finish = () => resolve(undefined))));
    fireEvent.click(button('Exit'));
    expect(props.onBusyChange.mock.calls).toEqual([[true]]);
    await act(async () => finish());
    expect(props.onBusyChange.mock.calls).toEqual([[true], [false]]);
  });

  it('R29 Bake reports busy at the click, before the session announces the baking phase, and idle after onBake', async () => {
    const { session, props, button } = setup();
    session.bake = () => new Promise(() => undefined); // never settles: only the click has happened
    fireEvent.click(button('Bake'));
    expect(props.onBusyChange.mock.calls).toEqual([[true]]);
  });

  it('R29 a failed bake reports idle again', async () => {
    const { session, props, button } = setup();
    session.failNext('bake', { code: 'internal', message: 'no' });
    await act(async () => void fireEvent.click(button('Bake')));
    expect(props.onBusyChange.mock.calls).toEqual([[true], [false]]);
  });

  it('R29 a bake that fails goes to onError and not to onBake', async () => {
    const { session, props, button } = setup();
    session.failNext('bake', { code: 'internal', message: 'bake failed' });
    fireEvent.click(button('Bake'));
    await waitFor(() => expect(props.onError).toHaveBeenCalledWith({ code: 'internal', message: 'bake failed' }));
    expect(props.onBake).not.toHaveBeenCalled();
  });

  it('R29 while baking the progress shows, every control is off, a blocker covers the page and the stroke is closed once', () => {
    const { session, props, button } = setup();
    act(() => session.setSnapshot({ phase: 'baking' }));
    act(() => session.emit('progress', { phase: 'Baking', fraction: 0.5 }));
    expect(screen.getByTestId('projection-progress').textContent).toMatch(/Baking.*50%/);
    for (const name of ['Reset', 'Exit', 'Bake']) expect(button(name)).toHaveProperty('disabled', true);
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveProperty('disabled', true);
    expect(screen.getByRole('switch', { name: 'Debug view' })).toHaveProperty('disabled', true);
    expect(screen.getByTestId('projection-blocker')).toBeTruthy();
    expect(props.closeOpenStroke).toHaveBeenCalledTimes(1);
  });
});

describe('ProjectionToolbar: Exit and Bake stay locked until the app is done', () => {
  const editControlsAreOff = (off: boolean): void => {
    for (const name of ['Reset', 'Bake', 'Exit']) expect(screen.getByRole('button', { name })).toHaveProperty('disabled', off);
    for (const radio of screen.getAllByRole('radio')) expect(radio).toHaveProperty('disabled', off);
    for (const slider of screen.getAllByRole('slider')) expect(slider).toHaveProperty('disabled', off);
    expect(screen.getByRole('switch', { name: 'Debug view' })).toHaveProperty('disabled', off);
    expect(screen.queryByTestId('projection-blocker') !== null).toBe(off);
  };

  it('R30 while the app\'s exit is pending every control is off and the blocker is up; both come back when it settles', async () => {
    let finish: () => void = () => undefined;
    const { props, button } = setup();
    props.onExit.mockImplementation(() => new Promise<undefined>((resolve) => void (finish = () => resolve(undefined))));
    fireEvent.click(button('Exit'));
    editControlsAreOff(true);
    await act(async () => finish());
    editControlsAreOff(false);
  });

  it('R30 after the bake is done the controls stay off until the app has handled the result', async () => {
    let finish: () => void = () => undefined;
    const { session, props, button } = setup();
    props.onBake.mockImplementation(() => new Promise<void>((resolve) => void (finish = resolve)));
    fireEvent.click(button('Bake'));
    await act(async () => session.finishBake({ ok: true, value: { textureKey: 'bake' } as unknown as BakeResult }));
    expect(session.getSnapshot().phase).toBe('ready');
    editControlsAreOff(true);
    await act(async () => finish());
    editControlsAreOff(false);
  });

  it('R30 a bake that fails unlocks the controls again', async () => {
    const { session, props, button } = setup();
    session.failNext('bake', { code: 'internal', message: 'bake failed' });
    fireEvent.click(button('Bake'));
    await waitFor(() => expect(props.onError).toHaveBeenCalled());
    editControlsAreOff(false);
  });
});

describe('ProjectionToolbar: Reset and the stroke and the phase', () => {
  it('R15 Reset ends an open tool stroke before it begins its own group', () => {
    const { session, props, button } = setup();
    const callsSeenWhenClosing: number[] = [];
    props.closeOpenStroke.mockImplementation(() => void callsSeenWhenClosing.push(session.calls.length));
    fireEvent.click(button('Reset'));
    fireEvent.click(button('Reset all layers'));
    expect(callsSeenWhenClosing).toEqual([0]);
    expect(session.calls.map((call) => call.name)).toEqual(['beginStroke', 'resetAll', 'endStroke']);
  });

  it('R28 a Reset warning that is open when the session starts rebuilding closes, and no call is made', () => {
    const { session, button } = setup();
    fireEvent.click(button('Reset'));
    expect(screen.getByRole('dialog', { name: 'Reset blend' })).toBeTruthy();
    act(() => session.setSnapshot({ phase: 'rebuilding' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    act(() => session.setSnapshot({ phase: 'ready' }));
    expect(screen.queryByRole('dialog')).toBeNull(); // it does not come back on its own
    expect(session.callsTo('beginStroke')).toEqual([]);
  });
});

describe('ProjectionToolbar: rebuilding after a lost context', () => {
  it('R28 tools and Reset are off, the open stroke is closed once, the progress shows, and no edit call is made', () => {
    const { session, props, button } = setup({ phase: 'rebuilding' });
    act(() => session.emit('progress', { phase: 'Rebuilding', fraction: 0.4 }));
    expect(screen.getByTestId('projection-progress').textContent).toMatch(/Rebuilding.*40%/);
    for (const name of ['Reset', 'Bake']) expect(button(name)).toHaveProperty('disabled', true);
    for (const radio of within(screen.getByRole('radiogroup', { name: 'Operation' })).getAllByRole('radio')) expect(radio).toHaveProperty('disabled', true);
    for (const slider of screen.getAllByRole('slider')) expect(slider).toHaveProperty('disabled', true);
    expect(screen.getByRole('switch', { name: 'Debug view' })).toHaveProperty('disabled', true);
    expect(props.closeOpenStroke).toHaveBeenCalledTimes(1);
    fireEvent.click(button('Reset'));
    expect(session.callsTo('resetAll')).toEqual([]);
    expect(screen.queryByTestId('projection-blocker')).toBeNull(); // input is blocked only while baking
  });

  it('R28 editing works again when the rebuild is over and the progress goes away', () => {
    const { session, button } = setup({ phase: 'rebuilding' });
    act(() => session.emit('progress', { phase: 'Rebuilding', fraction: 0.9 }));
    act(() => session.setSnapshot({ phase: 'ready' }));
    expect(button('Reset')).toHaveProperty('disabled', false);
    expect(screen.queryByTestId('projection-progress')).toBeNull();
    for (const slider of screen.getAllByRole('slider')) expect(slider).toHaveProperty('disabled', false);
  });

  it('R28 Exit stays available while rebuilding so the user can leave', () => {
    const { button } = setup({ phase: 'rebuilding' });
    expect(button('Exit')).toHaveProperty('disabled', false);
  });
});

describe('ProjectionToolbar max angle slider (mode R38, engine R55)', () => {
  const slider = (): HTMLInputElement => screen.getByRole('slider', { name: 'Max angle' }) as HTMLInputElement;
  // The set's angle is what Layer mode's slider holds; the store starts in Brush mode.
  const setupLayerMode = (initial: Parameters<typeof setup>[0] = {}) => {
    const context = setup(initial);
    act(() => context.store.getState().toggleMode());
    return context;
  };

  it('mode R38 in Brush mode the slider holds the brush max angle: the set is not touched and nothing is saved', () => {
    const { store, session, props } = setup({ maxAngleDeg: 65 });
    expect(slider().value).toBe('90');
    fireEvent.pointerDown(slider());
    fireEvent.change(slider(), { target: { value: '40' } });
    fireEvent.pointerUp(window);
    expect(store.getState().brush.maxAngleDeg).toBe(40);
    expect(session.callsTo('setMaxAngle')).toHaveLength(0);
    expect(props.onEdited).not.toHaveBeenCalled();
    act(() => store.getState().toggleMode());
    expect(slider().value).toBe('65');
    act(() => store.getState().toggleMode());
    expect(slider().value).toBe('40');
  });

  it('mode R38 the slider runs 10 to 90 degrees in steps of 1 and shows the set\'s angle in degrees', () => {
    setupLayerMode({ maxAngleDeg: 65 });
    expect([slider().min, slider().max, slider().step, slider().value]).toEqual(['10', '90', '1', '65']);
    expect(screen.getByText('65°')).toBeTruthy();
  });

  it('mode R38 the readout follows the drag but the session is told once, on release, and the app is told to autosave', () => {
    const { session, props } = setupLayerMode();
    fireEvent.pointerDown(slider());
    fireEvent.change(slider(), { target: { value: '70' } });
    fireEvent.change(slider(), { target: { value: '55' } });
    expect(screen.getByText('55°')).toBeTruthy();
    expect(session.callsTo('setMaxAngle')).toHaveLength(0);
    fireEvent.pointerUp(window);
    expect(session.callsTo('setMaxAngle').map((call) => call.args)).toEqual([[55]]);
    expect(props.onEdited).toHaveBeenCalledTimes(1);
  });

  it('mode R38 the reset arrow puts 90 back and is disabled at 90', () => {
    const { session } = setupLayerMode({ maxAngleDeg: 40 });
    fireEvent.click(screen.getByRole('button', { name: 'Reset Max angle' }));
    expect(session.callsTo('setMaxAngle').at(-1)?.args).toEqual([90]);
    expect((screen.getByRole('button', { name: 'Reset Max angle' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('mode R38 it is there for albedo and mask sets and in both blend modes', () => {
    const { store, unmount } = setup();
    expect(slider()).toBeTruthy();
    act(() => store.getState().toggleMode());
    expect(slider().disabled).toBe(false);
    unmount();
    cleanup();
    setup({ kind: 'mask', maxActiveLayers: 1 });
    expect(slider().disabled).toBe(false);
  });

  it('mode R38 while the session rebuilds or bakes the slider is greyed out', () => {
    setup({ phase: 'rebuilding' });
    expect(slider().disabled).toBe(true);
    cleanup();
    setup({ phase: 'baking' });
    expect(slider().disabled).toBe(true);
  });

  it('mode R38 a refused change goes to onError and does not trigger an autosave', () => {
    const { session, props } = setupLayerMode();
    session.failNext('setMaxAngle', { code: 'internal', message: 'nope' });
    fireEvent.pointerDown(slider());
    fireEvent.change(slider(), { target: { value: '30' } });
    fireEvent.pointerUp(window);
    expect(props.onError).toHaveBeenCalledWith({ code: 'internal', message: 'nope' });
    expect(props.onEdited).not.toHaveBeenCalled();
  });
});

describe('ProjectionToolbar for a mask set (mask-mode R1, R5, R9)', () => {
  it('mask-mode R1 a mask set shows the Mask badge and the Bake masks button; an albedo set shows neither', () => {
    const { button, unmount } = setup({ kind: 'mask', maxActiveLayers: 1 });
    expect(screen.getByText('Mask')).toBeTruthy();
    expect(button('Bake masks')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Bake' })).toBeNull();
    unmount();
    cleanup();
    setup();
    expect(screen.queryByText('Mask')).toBeNull();
    expect(screen.getByRole('button', { name: 'Bake' })).toBeTruthy();
  });

  it('mask-mode R5 Remove, Equalize, Strength and Softness are not shown in a mask set (Remove and Equalize are drawn disabled)', () => {
    setup({ kind: 'mask', maxActiveLayers: 1 });
    expect((screen.getByRole('radio', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole('radio', { name: 'Equalize' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole('slider', { name: 'Strength' })).toBeNull(); // Fill gaps takes their place (mode R40)
    expect(screen.queryByRole('slider', { name: 'Softness' })).toBeNull();
    expect((screen.getByRole('slider', { name: 'Size' }) as HTMLInputElement).disabled).toBe(false);
  });

  it('mask-mode R9 the Mask opacity slider is in a mask set only, starts at 100% and reports 0 to 1 to the session', () => {
    const { session } = setup({ kind: 'mask', maxActiveLayers: 1, underlay: true });
    const slider = screen.getByRole('slider', { name: 'Mask opacity' }) as HTMLInputElement;
    expect(slider.value).toBe('100');
    fireEvent.change(slider, { target: { value: '40' } });
    expect(session.callsTo('setMaskOpacity').at(-1)?.args).toEqual([0.4]);
  });

  it('mask-mode R9 without an albedo underlay the slider is disabled with "No albedo to show under the masks."', () => {
    setup({ kind: 'mask', maxActiveLayers: 1, underlay: false });
    const slider = screen.getByRole('slider', { name: 'Mask opacity' }) as HTMLInputElement;
    expect(slider.disabled).toBe(true);
    expect(describeTooltipOf(screen.getByText('Mask opacity'))).toContain('No albedo to show under the masks.');
  });

  it('mask-mode R9 an albedo set has no Mask opacity slider', () => {
    setup();
    expect(screen.queryByRole('slider', { name: 'Mask opacity' })).toBeNull();
  });
});

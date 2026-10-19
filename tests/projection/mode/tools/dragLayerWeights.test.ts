import { describe, expect, it, vi } from 'vitest';
import { toggleLayerActive } from '../../../../src/projection/mode/input/toggleLayerActive';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createLayerDrag, PX_PER_FULL_RANGE } from '../../../../src/projection/mode/tools/dragLayerWeights';
import { createFakeProjectionSession } from '../fakeProjectionSession';

function setup(initial: Parameters<typeof createFakeProjectionSession>[0] = {}, activeLayers = [true, false, true, false, false, false]) {
  const store = createModeStore();
  store.getState().setActiveLayers(activeLayers);
  store.getState().toggleMode(); // Layer mode
  const session = createFakeProjectionSession(initial);
  const onEdited = vi.fn();
  const onError = vi.fn();
  const drag = createLayerDrag({ store, session, onEdited, onError });
  const sent = () => session.callsTo('applyLayerDrag').map((call) => call.args[0] as { op: string; amount: number });
  return { store, session, onEdited, onError, drag, sent };
}
const at = (x: number, y = 100) => ({ x, y });
const sum = (values: { amount: number }[]): number => values.reduce((total, value) => total + value.amount, 0);

describe('createLayerDrag: amounts', () => {
  it('R11 a drag right sends a positive amount and a drag left a negative one, in units of 1 / PX_PER_FULL_RANGE', () => {
    expect(PX_PER_FULL_RANGE).toBe(400);
    const { drag, sent } = setup();
    drag.start(at(100));
    drag.move(at(140));
    drag.move(at(100));
    expect(sent()).toEqual([
      { op: 'add-remove', amount: 40 / 400 },
      { op: 'add-remove', amount: -40 / 400 },
    ]);
  });

  it('R11 each call carries only the movement since the previous call, never a running total', () => {
    const { drag, sent } = setup();
    drag.start(at(100));
    drag.move(at(140));
    drag.move(at(200));
    drag.move(at(200));
    expect(sent().map((call) => call.amount)).toEqual([0.1, 0.15]); // the still sample sends nothing
  });

  it('R11 a drag split into one frame or into ten sends the same total', () => {
    const one = setup();
    one.drag.start(at(100));
    one.drag.move(at(260));
    const ten = setup();
    ten.drag.start(at(100));
    for (let i = 1; i <= 10; i += 1) ten.drag.move(at(100 + i * 16));
    expect(sum(one.sent())).toBeCloseTo(0.4, 9);
    expect(sum(ten.sent())).toBeCloseTo(0.4, 9);
    expect(ten.sent()).toHaveLength(10);
  });

  it('R25 vertical movement sends nothing', () => {
    const { drag, session } = setup();
    drag.start(at(100, 100));
    drag.move(at(100, 180));
    drag.move(at(100, 20));
    expect(session.callsTo('applyLayerDrag')).toEqual([]);
  });

  it('R11 the operation comes from the toggle at the press: Equalize sends equalize, and a key press after the press does not change it', () => {
    const { store, drag, sent } = setup();
    store.getState().selectOperation('equalize');
    drag.start(at(100));
    store.getState().selectOperation('add'); // between the press and the first movement
    drag.move(at(120));
    store.getState().selectOperation('equalize');
    store.getState().selectOperation('add'); // and again mid-drag
    drag.move(at(140));
    expect(sent().map((call) => call.op)).toEqual(['equalize', 'equalize']);
  });

  it('R11 the active flags are in the session when the drag runs: the store\'s flags, pushed by the toggle', () => {
    const { store, session, drag, sent } = setup({}, [false, false, false, false, false, false]);
    toggleLayerActive(store, session, 1);
    toggleLayerActive(store, session, 4);
    drag.start(at(100));
    drag.move(at(150));
    expect(session.getSnapshot().activeLayers).toEqual(store.getState().activeLayers);
    expect(session.getSnapshot().activeLayers).toEqual([false, true, false, false, true, false]);
    expect(sent()).toHaveLength(1);
    expect(session.calls.findIndex((call) => call.name === 'setLayerActive')).toBeLessThan(session.calls.findIndex((call) => call.name === 'beginStroke'));
  });

  it('R9 a Restore or Remove chosen in Brush mode is Equalize or Add/Remove in Layer mode', () => {
    const remove = setup();
    remove.store.getState().toggleMode(); // back to Brush
    remove.store.getState().selectOperation('remove');
    remove.store.getState().toggleMode();
    remove.drag.start(at(0));
    remove.drag.move(at(40));
    expect(remove.sent()[0]?.op).toBe('add-remove');
    const restore = setup();
    restore.store.getState().toggleMode();
    restore.store.getState().selectOperation('restore');
    restore.store.getState().toggleMode();
    restore.drag.start(at(0));
    restore.drag.move(at(40));
    expect(restore.sent()[0]?.op).toBe('equalize');
  });
});

describe('createLayerDrag: the stroke', () => {
  it('R15 one drag is one beginStroke, its calls and one endStroke, then onEdited once', () => {
    const { session, drag, onEdited } = setup();
    drag.start(at(100));
    drag.move(at(150));
    drag.move(at(200));
    expect(onEdited).not.toHaveBeenCalled();
    drag.end();
    expect(session.calls.map((call) => call.name)).toEqual(['beginStroke', 'applyLayerDrag', 'applyLayerDrag', 'endStroke']);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R15 a press and release with no movement make no engine call and no onEdited', () => {
    const { session, drag, onEdited } = setup();
    drag.start(at(100));
    drag.move(at(100));
    drag.end();
    expect(session.calls).toEqual([]);
    expect(onEdited).not.toHaveBeenCalled();
  });

  it('R11 with no active layer nothing is begun or sent', () => {
    const { session, drag, onEdited } = setup({}, [false, false, false, false, false, false]);
    drag.start(at(100));
    drag.move(at(200));
    drag.end();
    expect(session.calls).toEqual([]);
    expect(onEdited).not.toHaveBeenCalled();
  });

  it('R15 end is safe at any time: with no drag, twice, and moves after it send nothing', () => {
    const { session, drag, onEdited } = setup();
    drag.end();
    drag.start(at(100));
    drag.move(at(150));
    expect(drag.isOpen()).toBe(true);
    drag.end();
    drag.end();
    drag.move(at(300));
    expect(drag.isOpen()).toBe(false);
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(session.callsTo('applyLayerDrag')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R15 a second press while a drag is open does not start another stroke', () => {
    const { session, drag } = setup();
    drag.start(at(100));
    drag.move(at(150));
    drag.start(at(500));
    drag.move(at(550));
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(session.callsTo('applyLayerDrag').map((call) => (call.args[0] as { amount: number }).amount)).toEqual([0.125, 1]); // the second press moved nothing
  });

  it('R28 nothing starts or is sent unless the session is ready, and end still closes an open drag', () => {
    const { session, drag } = setup({ phase: 'rebuilding' });
    drag.start(at(100));
    drag.move(at(200));
    expect(session.calls).toEqual([]);
    session.setSnapshot({ phase: 'ready' });
    drag.start(at(100));
    drag.move(at(150));
    session.setSnapshot({ phase: 'rebuilding' });
    const before = session.calls.length;
    drag.move(at(300));
    expect(session.calls).toHaveLength(before);
    drag.end();
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R15 a stroke the engine refuses to begin goes to onError and sends nothing', () => {
    const { session, drag, onError, onEdited } = setup();
    session.failNext('beginStroke', { code: 'internal', message: 'no stroke' });
    drag.start(at(100));
    drag.move(at(200));
    drag.move(at(250));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: 'internal', message: 'no stroke' });
    expect(session.callsTo('applyLayerDrag')).toEqual([]);
    drag.end();
    expect(session.callsTo('endStroke')).toEqual([]);
    expect(onEdited).not.toHaveBeenCalled();
  });

  it('R15 a failed drag call is reported once, nothing more is sent, and the stroke still closes', () => {
    const { session, drag, onError, onEdited } = setup();
    drag.start(at(100));
    drag.move(at(150));
    session.failNext('applyLayerDrag', { code: 'internal', message: 'bad drag' });
    drag.move(at(200));
    drag.move(at(250));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: 'internal', message: 'bad drag' });
    expect(session.callsTo('applyLayerDrag')).toHaveLength(2);
    drag.end();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });
});

// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { toggleLayerActive } from '../../../../src/projection/mode/input/toggleLayerActive';
import { createModeStore } from '../../../../src/projection/mode/modeStore';
import { createBrushStroke } from '../../../../src/projection/mode/tools/paintBrush';
import { createFakeProjectionSession } from '../fakeProjectionSession';
import { createFakeViewportHandle } from '../fakeViewportHandle';

// With the fake handle one world unit is 100 px, so a brush of 60 px is a radius of 0.6 and stamps are 0.15 world units (15 px) apart.
function setup(initial: Parameters<typeof createFakeProjectionSession>[0] = {}) {
  const store = createModeStore();
  const session = createFakeProjectionSession(initial);
  const handle = createFakeViewportHandle();
  const onEdited = vi.fn();
  const onError = vi.fn();
  const stroke = createBrushStroke({ store, session, handle, onEdited, onError });
  const stamps = () =>
    session.callsTo('stamp').map((call) => call.args[0] as { point: [number, number, number]; radiusWorld: number; hardness: number; strength: number; maxAngleDeg: number; exposure: number; op: string });
  return { store, session, handle, onEdited, onError, stroke, stamps };
}

describe('createBrushStroke: the stroke and its stamps', () => {
  it('R10 a stroke is one beginStroke, its stamps and one endStroke, then onEdited once', () => {
    const { session, stroke, onEdited } = setup();
    stroke.start(100, 100);
    stroke.move(160, 100);
    expect(onEdited).not.toHaveBeenCalled();
    stroke.end();
    const names = session.calls.map((call) => call.name);
    expect(names[0]).toBe('beginStroke');
    expect(names.at(-1)).toBe('endStroke');
    expect(names.filter((name) => name === 'beginStroke')).toHaveLength(1);
    expect(names.filter((name) => name === 'endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R10 the first stamp is at the press and carries hardness = 1 - softness, strength / 100 and the world radius', () => {
    const { store, stroke, stamps } = setup();
    store.getState().setBrush({ sizePx: 60, strength: 80, softness: 0.25 });
    stroke.start(100, 100);
    expect(stamps()).toHaveLength(1);
    expect(stamps()[0]).toEqual({ point: [1, 1, 0], radiusWorld: 0.6, hardness: 0.75, strength: 0.8, maxAngleDeg: 90, exposure: 0.25, op: 'add' });
  });

  it('R38 every stamp of a stroke carries the brush max angle as it was at the press', () => {
    const { store, stroke, stamps } = setup();
    store.getState().setBrush({ maxAngleDeg: 40 });
    stroke.start(100, 100);
    store.getState().setBrush({ maxAngleDeg: 70 });
    stroke.move(200, 100);
    expect(stamps().length).toBeGreaterThan(1);
    expect(new Set(stamps().map((stamp) => stamp.maxAngleDeg))).toEqual(new Set([40]));
  });

  it('R10 every path stamp carries exposure 0.25, the travel it stands for in radii, however far the move', () => {
    const { stroke, stamps } = setup();
    stroke.start(100, 100);
    stroke.move(160, 100);
    stroke.move(160, 400);
    expect(stamps().length).toBeGreaterThan(10);
    expect(stamps().every((stamp) => stamp.exposure === 0.25)).toBe(true);
  });

  it('R10 each operation reaches the engine under its own name, restore included', () => {
    for (const operation of ['add', 'remove', 'equalize', 'restore'] as const) {
      const { store, stroke, stamps } = setup();
      store.getState().selectOperation(operation);
      stroke.start(100, 100);
      expect(stamps()[0]?.op).toBe(operation);
    }
  });

  it('R10 a fast move is filled with stamps 0.25 x the radius apart, in order, up to the new point', () => {
    const { stroke, stamps } = setup();
    stroke.start(100, 100); // world (1, 1), radius 0.6, spacing 0.15
    stroke.move(160, 100); // 0.6 world units to the right: four more stamps
    const xs = stamps().map((stamp) => stamp.point[0]);
    expect(xs).toHaveLength(5);
    xs.forEach((x, i) => expect(x).toBeCloseTo(1 + 0.15 * i, 9));
    expect(stamps().every((stamp) => stamp.point[1] === 1)).toBe(true);
  });

  it('R10 a move shorter than the spacing places nothing, and the distance adds up over samples', () => {
    const { stroke, stamps } = setup();
    stroke.start(100, 100);
    stroke.move(108, 100); // 0.08
    expect(stamps()).toHaveLength(1);
    stroke.move(116, 100); // 0.16 from the last stamp: one stamp at 0.15
    expect(stamps()).toHaveLength(2);
    expect(stamps()[1]?.point[0]).toBeCloseTo(1.15, 9);
  });

  it('R10 a path that turns still gets a stamp every 0.25 x radius of travel, not of distance from the last stamp', () => {
    const { stroke, stamps } = setup();
    stroke.start(100, 100); // spacing 0.15
    stroke.move(110, 100); // 0.1 travelled
    expect(stamps()).toHaveLength(1);
    stroke.move(110, 110); // 0.2 travelled in total, though only 0.141 from the first stamp
    expect(stamps()).toHaveLength(2);
    expect(stamps()[1]?.point[0]).toBeCloseTo(1.1, 9);
    expect(stamps()[1]?.point[1]).toBeCloseTo(1.05, 9);
    stroke.move(110, 130); // 0.2 more: the next stamp is 0.15 of travel after the last
    expect(stamps()).toHaveLength(3);
    expect(stamps()[2]?.point[1]).toBeCloseTo(1.2, 9);
  });

  it('R10 the settings are those of the press: a key press or slider change before the stroke reaches the model does not change it', () => {
    const { store, handle, stroke, stamps } = setup();
    handle.hitsModel = (x) => x >= 100;
    store.getState().setBrush({ sizePx: 60, strength: 80, softness: 0.25 });
    stroke.start(50, 100);
    store.getState().selectOperation('restore');
    store.getState().setBrush({ sizePx: 200, strength: 10, softness: 1 });
    stroke.move(120, 100);
    expect(stamps()).toEqual([{ point: [1.2, 1, 0], radiusWorld: 0.6, hardness: 0.75, strength: 0.8, maxAngleDeg: 90, exposure: 0.25, op: 'add' }]);
  });

  it('R10 the engine holds the store\'s active flags while the stroke runs, pushed by the toggle', () => {
    const { store, session, stroke } = setup();
    toggleLayerActive(store, session, 0);
    toggleLayerActive(store, session, 3);
    stroke.start(100, 100);
    stroke.move(160, 100);
    expect(session.getSnapshot().activeLayers).toEqual(store.getState().activeLayers);
    expect(session.getSnapshot().activeLayers).toEqual([true, false, false, true, false, false]);
    expect(session.calls.findIndex((call) => call.name === 'setLayerActive')).toBeLessThan(session.calls.findIndex((call) => call.name === 'beginStroke'));
  });

  it('R22 the world radius is fixed when the stroke starts: zoom and slider changes do not reach it', () => {
    const { store, handle, stroke, stamps } = setup();
    stroke.start(100, 100);
    expect(stroke.strokeRadiusWorld()).toBe(0.6);
    handle.pxPerWorld = 200; // zoom in
    store.getState().setBrush({ sizePx: 200, strength: 10, softness: 1 });
    stroke.move(150, 100);
    expect(stamps().every((stamp) => stamp.radiusWorld === 0.6 && stamp.strength === 0.5 && stamp.hardness === 0.5)).toBe(true);
  });

  it('R22 the next stroke takes the size, strength and softness and the zoom of that moment', () => {
    const { store, handle, stroke, stamps } = setup();
    stroke.start(100, 100);
    stroke.end();
    handle.pxPerWorld = 200;
    store.getState().setBrush({ sizePx: 100 });
    stroke.start(100, 100);
    expect(stamps().at(-1)?.radiusWorld).toBe(0.5);
    expect(stroke.strokeRadiusWorld()).toBe(0.5);
  });

  it('R10 a press beside the model starts nothing; the stroke begins at the first sample that hits it', () => {
    const { session, handle, stroke, stamps, onEdited } = setup();
    handle.hitsModel = (x) => x >= 100;
    stroke.start(50, 100);
    stroke.move(60, 100);
    expect(session.calls).toEqual([]);
    expect(stroke.isOpen()).toBe(false);
    stroke.move(120, 100);
    expect(stroke.isOpen()).toBe(true);
    expect(stamps()).toHaveLength(1);
    expect(stamps()[0]?.point[0]).toBeCloseTo(1.2, 9);
    stroke.end();
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R10 a press and release that never touch the model make no engine call and no onEdited', () => {
    const { session, handle, stroke, onEdited } = setup();
    handle.hitsModel = () => false;
    stroke.start(50, 100);
    stroke.move(60, 100);
    stroke.end();
    expect(session.calls).toEqual([]);
    expect(onEdited).not.toHaveBeenCalled();
  });

  it('R10 leaving the model mid-stroke places nothing and the path resumes from the last stamp', () => {
    const { handle, stroke, stamps } = setup();
    stroke.start(100, 100);
    handle.hitsModel = () => false;
    stroke.move(300, 100);
    expect(stamps()).toHaveLength(1);
    handle.hitsModel = () => true;
    stroke.move(130, 100); // 0.3 from the last stamp: two stamps
    expect(stamps()).toHaveLength(3);
    expect(stroke.isOpen()).toBe(true);
  });
});

describe('createBrushStroke: build-up while held', () => {
  it('R10 a build-up stamp sits at the last point on the model and carries exposure = frame time / 0.5 s', () => {
    const { stroke, stamps } = setup();
    stroke.start(100, 100);
    stroke.move(130, 100);
    const before = stamps().length;
    expect(stroke.buildUp(0.05)).toBe(true);
    expect(stamps()).toHaveLength(before + 1);
    const built = stamps().at(-1)!;
    expect(built.point).toEqual([1.3, 1, 0]);
    expect(built.exposure).toBeCloseTo(0.1, 12);
    expect(built.strength).toBe(0.5);
    expect(built.radiusWorld).toBe(0.6);
  });

  it('R10 a frame counts for at most 0.1 s, so a stalled tab does not stamp a whole second at once', () => {
    const { stroke, stamps } = setup();
    stroke.start(100, 100);
    stroke.buildUp(2);
    expect(stamps().at(-1)?.exposure).toBeCloseTo(0.2, 12);
  });

  it('R10 one second of hold at 30 and at 60 frames per second adds the same total exposure', () => {
    const total = (framesPerSecond: number): number => {
      const { stroke, stamps } = setup();
      stroke.start(100, 100);
      const first = stamps().length;
      for (let i = 0; i < framesPerSecond; i += 1) stroke.buildUp(1 / framesPerSecond);
      return stamps().slice(first).reduce((sum, stamp) => sum + stamp.exposure, 0);
    };
    expect(total(60)).toBeCloseTo(2, 9); // 1 s / 0.5 s
    expect(total(30)).toBeCloseTo(total(60), 9);
  });

  it('R10 there is nothing to build up before a stroke is open, after it closed, or with no time passed', () => {
    const { session, handle, stroke } = setup();
    handle.hitsModel = () => false;
    stroke.start(50, 100);
    expect(stroke.buildUp(0.05)).toBe(false);
    expect(session.callsTo('stamp')).toHaveLength(0);
    handle.hitsModel = () => true;
    stroke.start(100, 100);
    expect(stroke.buildUp(0)).toBe(false);
    stroke.end();
    expect(stroke.buildUp(0.05)).toBe(false);
    expect(session.callsTo('stamp')).toHaveLength(1);
  });

  it('R15 build-up stamps are part of the open stroke: still one beginStroke and one endStroke', () => {
    const { session, stroke } = setup();
    stroke.start(100, 100);
    stroke.buildUp(0.05);
    stroke.buildUp(0.05);
    stroke.end();
    expect(session.callsTo('beginStroke')).toHaveLength(1);
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(session.callsTo('stamp')).toHaveLength(3);
  });

  it('R28 no build-up while the session is not ready or after a failed stamp', () => {
    const { session, stroke } = setup();
    stroke.start(100, 100);
    session.setSnapshot({ phase: 'rebuilding' });
    expect(stroke.buildUp(0.05)).toBe(false);
    session.setSnapshot({ phase: 'ready' });
    session.failNext('stamp', { code: 'internal', message: 'bad stamp' });
    expect(stroke.buildUp(0.05)).toBe(true);
    expect(stroke.buildUp(0.05)).toBe(false);
  });

  it('R10 move says whether it placed a stamp', () => {
    const { stroke } = setup();
    stroke.start(100, 100);
    expect(stroke.move(104, 100)).toBe(false); // 0.04 of 0.15
    expect(stroke.move(120, 100)).toBe(true);
  });
});

describe('createBrushStroke: safety', () => {
  it('R15 end closes the stroke once; ending again or ending with no stroke does nothing', () => {
    const { session, stroke, onEdited } = setup();
    stroke.end();
    expect(session.calls).toEqual([]);
    stroke.start(100, 100);
    expect(stroke.isOpen()).toBe(true);
    stroke.end();
    stroke.end();
    expect(stroke.isOpen()).toBe(false);
    expect(stroke.strokeRadiusWorld()).toBeNull();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });

  it('R15 moves after the stroke is closed place nothing, and a new press starts a new stroke', () => {
    const { session, stroke } = setup();
    stroke.start(100, 100);
    stroke.end();
    stroke.move(200, 100);
    expect(session.callsTo('stamp')).toHaveLength(1);
    stroke.start(100, 100);
    expect(session.callsTo('beginStroke')).toHaveLength(2);
  });

  it('R28 nothing starts or stamps unless the session is ready, and end still closes an open stroke', () => {
    const { session, stroke, stamps } = setup({ phase: 'rebuilding' });
    stroke.start(100, 100);
    expect(session.calls).toEqual([]);
    session.setSnapshot({ phase: 'ready' });
    stroke.start(100, 100);
    session.setSnapshot({ phase: 'rebuilding' });
    const before = session.calls.length;
    stroke.move(200, 100);
    expect(session.calls).toHaveLength(before);
    expect(stamps()).toHaveLength(1);
    stroke.end();
    expect(session.callsTo('endStroke')).toHaveLength(1);
  });

  it('R10 a stroke the engine refuses to begin goes to onError and takes no stamps', () => {
    const { session, stroke, onError, onEdited } = setup();
    session.failNext('beginStroke', { code: 'internal', message: 'no stroke' });
    stroke.start(100, 100);
    expect(onError).toHaveBeenCalledWith({ code: 'internal', message: 'no stroke' });
    expect(session.callsTo('stamp')).toHaveLength(0);
    expect(stroke.isOpen()).toBe(false);
    stroke.end();
    expect(session.callsTo('endStroke')).toHaveLength(0);
    expect(onEdited).not.toHaveBeenCalled();
  });

  it('R10 a failed stamp is reported once, later stamps are skipped, and the stroke still closes', () => {
    const { session, stroke, onError, onEdited } = setup();
    stroke.start(100, 100);
    session.failNext('stamp', { code: 'internal', message: 'bad stamp' });
    stroke.move(160, 100);
    stroke.move(220, 100);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith({ code: 'internal', message: 'bad stamp' });
    expect(session.callsTo('stamp')).toHaveLength(2); // the press, and the one that failed
    stroke.end();
    expect(session.callsTo('endStroke')).toHaveLength(1);
    expect(onEdited).toHaveBeenCalledTimes(1);
  });
});

describe('createBrushStroke in a mask set (mask-mode R5)', () => {
  it('mask-mode R5 a stamp is fixed at strength 100% and softness 0 whatever the sliders hold, and names the operation the user chose', () => {
    const { store, stroke, stamps } = setup();
    store.getState().enterSet([true, false, false, false, false, false], 'mask');
    store.getState().setBrush({ sizePx: 60, strength: 20, softness: 0.8 });
    stroke.start(100, 100);
    expect(stamps()[0]).toMatchObject({ hardness: 1, strength: 1, op: 'add' });
    stroke.end();
    store.getState().selectOperation('restore');
    stroke.start(100, 100);
    expect(stamps().at(-1)).toMatchObject({ op: 'restore' });
  });
});

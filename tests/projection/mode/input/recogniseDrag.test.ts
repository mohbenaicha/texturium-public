import { describe, expect, it } from 'vitest';
import { advanceDrag, beginDrag, BIN_PX, LOCK_PX, SWITCH_RATIO, type DragEvent, type DragModifiers, type DragState } from '../../../../src/projection/mode/input/recogniseDrag';

const NONE: DragModifiers = { shift: false, alt: false, ctrl: false };
const SHIFT: DragModifiers = { ...NONE, shift: true };
const ALT: DragModifiers = { ...NONE, alt: true };
const CTRL: DragModifiers = { ...NONE, ctrl: true };

// Starts a drag at (100, 100) and feeds the points one by one; returns every event that came out.
function run(state: DragState, points: [number, number][]): DragEvent[] {
  const events: DragEvent[] = [];
  let current = state;
  for (const [x, y] of points) {
    const step = advanceDrag(current, { x, y });
    current = step.state;
    if (step.event !== null) events.push(step.event);
  }
  return events;
}
const start = (mode: 'brush' | 'layer', modifiers: DragModifiers): DragState => {
  const state = beginDrag(mode, modifiers, { x: 100, y: 100 });
  if (state === null) throw new Error('expected a gesture');
  return state;
};
const total = (events: DragEvent[]): number => events.reduce((sum, event) => sum + event.delta, 0);

describe('beginDrag: which presses are ours', () => {
  it('R23 Shift in Brush mode and Alt in Brush mode start a gesture', () => {
    expect(beginDrag('brush', SHIFT, { x: 0, y: 0 })).not.toBeNull();
    expect(beginDrag('brush', ALT, { x: 0, y: 0 })).not.toBeNull();
  });

  it('R25 Ctrl in Layer mode starts a gesture', () => {
    expect(beginDrag('layer', CTRL, { x: 0, y: 0 })).not.toBeNull();
  });

  it('R25 Ctrl in Brush mode is not a gesture, and neither are Shift or Alt in Layer mode', () => {
    expect(beginDrag('brush', CTRL, { x: 0, y: 0 })).toBeNull();
    expect(beginDrag('layer', SHIFT, { x: 0, y: 0 })).toBeNull();
    expect(beginDrag('layer', ALT, { x: 0, y: 0 })).toBeNull();
  });

  it('R23 a plain press is not a gesture in either mode (it paints in Brush mode)', () => {
    expect(beginDrag('brush', NONE, { x: 0, y: 0 })).toBeNull();
    expect(beginDrag('layer', NONE, { x: 0, y: 0 })).toBeNull();
  });

  it('R23 with Shift and Alt together Shift wins, and letting go of the key mid-drag changes nothing', () => {
    const state = start('brush', { shift: true, alt: true, ctrl: false });
    expect(run(state, [[110, 100]])[0]?.kind).toBe('brush-size');
  });

  it('R25 Ctrl together with Shift in Brush mode gives Shift\'s gesture, not a layer drag', () => {
    expect(run(start('brush', { shift: true, alt: false, ctrl: true }), [[110, 100]])[0]?.kind).toBe('brush-size');
  });
});

describe('advanceDrag: Shift and Ctrl drags are one-axis', () => {
  it('R23 Shift drag right is a positive size change in pixels and left is negative, from the first pixel', () => {
    const events = run(start('brush', SHIFT), [[101, 100], [105, 100], [100, 100]]);
    expect(events).toEqual([
      { kind: 'brush-size', delta: 1, axis: 'x' },
      { kind: 'brush-size', delta: 4, axis: 'x' },
      { kind: 'brush-size', delta: -5, axis: 'x' },
    ]);
  });

  it('R24 mostly vertical movement during a Shift drag changes nothing and sends nothing, even with a little left/right in it', () => {
    expect(run(start('brush', SHIFT), [[100, 140], [100, 60]])).toEqual([]);
    expect(run(start('brush', SHIFT), [[110, 140]])).toEqual([]);
    expect(run(start('brush', SHIFT), [[104, 120], [108, 140], [111, 160]])).toEqual([]);
  });

  it('R24 a stretch that is mostly left/right then counts again after a vertical one', () => {
    expect(run(start('brush', SHIFT), [[100, 120], [100, 140], [120, 140]])).toEqual([{ kind: 'brush-size', delta: 20, axis: 'x' }]);
  });

  it('R24 a slightly crooked left/right Shift line counts in full along the left/right axis', () => {
    const events = run(start('brush', SHIFT), [[110, 103], [120, 106], [130, 109]]);
    expect(total(events)).toBe(30);
    expect(events.every((event) => event.kind === 'brush-size')).toBe(true);
  });

  it('R24 mostly vertical Ctrl movement in Layer mode sends nothing', () => {
    expect(run(start('layer', CTRL), [[103, 130], [106, 160]])).toEqual([]);
    expect(run(start('layer', CTRL), [[100, 130], [100, 160], [100, 190]])).toEqual([]);
  });

  it('R25 Ctrl drag in Layer mode sends layer-amount on x: right positive, left negative', () => {
    expect(run(start('layer', CTRL), [[130, 100], [90, 80]])).toEqual([
      { kind: 'layer-amount', delta: 30, axis: 'x' },
      { kind: 'layer-amount', delta: -40, axis: 'x' },
    ]);
  });

  it('R11 the pieces of a drag add up to the same total however it is split into frames', () => {
    const oneFrame = run(start('layer', CTRL), [[180, 100]]);
    const tenFrames = run(start('layer', CTRL), Array.from({ length: 10 }, (_, i): [number, number] => [100 + (i + 1) * 8, 100]));
    expect(total(oneFrame)).toBe(80);
    expect(total(tenFrames)).toBe(80);
  });

  it('R23 a point that has not moved, or is not a number, gives no event', () => {
    expect(run(start('brush', SHIFT), [[100, 100], [Number.NaN, 100], [Infinity, 100]])).toEqual([]);
  });
});

describe('advanceDrag: Alt movement follows the direction the user means', () => {
  it('R24 nothing is sent until the pointer is LOCK_PX from the start', () => {
    expect(LOCK_PX).toBe(4);
    expect(run(start('brush', ALT), [[102, 101], [103, 102], [101, 100]])).toEqual([]);
  });

  it('R23 a mostly horizontal start locks to x and changes softness; right is positive', () => {
    const events = run(start('brush', ALT), [[106, 102], [112, 102]]);
    expect(events).toEqual([
      { kind: 'brush-softness', delta: 6, axis: 'x' }, // the whole distance since the press
      { kind: 'brush-softness', delta: 6, axis: 'x' },
    ]);
  });

  it('R23 a mostly vertical start locks to y and changes strength; up is positive', () => {
    const events = run(start('brush', ALT), [[101, 90], [101, 80]]);
    expect(events).toEqual([
      { kind: 'brush-strength', delta: 10, axis: 'y' },
      { kind: 'brush-strength', delta: 10, axis: 'y' },
    ]);
    expect(run(start('brush', ALT), [[100, 110]])).toEqual([{ kind: 'brush-strength', delta: -10, axis: 'y' }]);
  });

  it('R24 the setting changes inside one Alt hold when the movement clearly turns the other way', () => {
    const events = run(start('brush', ALT), [[110, 100], [110, 90], [110, 80]]);
    expect(events).toEqual([
      { kind: 'brush-softness', delta: 10, axis: 'x' },
      { kind: 'brush-strength', delta: 10, axis: 'y' }, // the stretch just read is all counted on the new setting
      { kind: 'brush-strength', delta: 10, axis: 'y' },
    ]);
    // and back again
    expect(run(start('brush', ALT), [[100, 88], [112, 88]])).toEqual([
      { kind: 'brush-strength', delta: 12, axis: 'y' },
      { kind: 'brush-softness', delta: 12, axis: 'x' },
    ]);
  });

  it('R24 the other direction must be at least twice the current one to switch: a diagonal or crooked line stays put', () => {
    expect(SWITCH_RATIO).toBe(2);
    expect(BIN_PX).toBe(8);
    expect(run(start('brush', ALT), [[110, 100], [116, 92]])[1]).toEqual({ kind: 'brush-softness', delta: 6, axis: 'x' });
    const crooked = run(start('brush', ALT), [[110, 100], [118, 104], [126, 108], [134, 112], [142, 116]]);
    expect(crooked.every((event) => event.kind === 'brush-softness')).toBe(true);
    expect(total(crooked)).toBe(42);
  });

  it('R24 the component across the current setting is ignored: strength never moves while the stretch is read as left/right', () => {
    const events = run(start('brush', ALT), [[108, 102], [116, 106], [124, 110]]);
    expect(events.map((event) => event.kind)).toEqual(['brush-softness', 'brush-softness', 'brush-softness']);
    expect(total(events)).toBe(24);
  });

  it('R24 equal distances at the first reading go to x', () => {
    expect(run(start('brush', ALT), [[105, 105]])[0]?.kind).toBe('brush-softness');
  });

  it('R24 movement before the lock is not lost: the sum along the locked axis is the net movement', () => {
    const events = run(start('brush', ALT), [[101, 100], [102, 101], [103, 100], [104, 101], [90, 101]]);
    expect(total(events)).toBe(-10);
  });

  it('R24 a new drag starts unlocked', () => {
    run(start('brush', ALT), [[110, 100]]);
    expect(run(start('brush', ALT), [[100, 110]])[0]?.kind).toBe('brush-strength');
  });
});

describe('advanceDrag: purity', () => {
  it('R24 advancing returns a new state and leaves the old one alone', () => {
    const state = start('brush', ALT);
    const before = JSON.stringify(state);
    const step = advanceDrag(state, { x: 120, y: 100 });
    expect(JSON.stringify(state)).toBe(before);
    expect(step.state).not.toBe(state);
    expect(advanceDrag(state, { x: 120, y: 100 }).event).toEqual(step.event);
  });
});

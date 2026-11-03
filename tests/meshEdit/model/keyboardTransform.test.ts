import { PerspectiveCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { IDLE, stepKeyboardTransform, type StepResult, type TransformInput, type TransformState, type ViewContext } from '../../../src/meshEdit/model/keyboardTransform';

function makeView(hasSelection = true, pointer = { x: 400, y: 300 }): ViewContext {
  const camera = new PerspectiveCamera(50, 800 / 600, 0.1, 100);
  camera.position.set(0, 0, 10);
  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();
  return { camera, pivot: new Vector3(0, 0, 0), width: 800, height: 600, hasSelection, pointer };
}

const key = (name: Extract<TransformInput, { type: 'key' }>['key']): TransformInput => ({ type: 'key', key: name });
const at = (type: 'down' | 'move', x: number, y: number): TransformInput => ({ type, x, y });

function run(view: ViewContext, inputs: TransformInput[], from: TransformState = IDLE): StepResult {
  let result: StepResult = { state: from, outcome: 'none', delta: null };
  for (const input of inputs) result = stepKeyboardTransform(result.state, input, view);
  return result;
}

const translationOf = (result: StepResult): number[] => [result.delta!.elements[12]!, result.delta!.elements[13]!, result.delta!.elements[14]!];

describe('R15 keyboard transform states', () => {
  it('R15 G, S or R start the operation at once from the cursor when something is selected, with no change yet', () => {
    for (const [name, op] of [['g', 'move'], ['s', 'scale'], ['r', 'rotate']] as const) {
      const result = run(makeView(), [key(name)]);
      expect(result.state).toEqual({ phase: 'dragging', op, axis: null, start: { x: 400, y: 300 }, last: { x: 400, y: 300 } });
      expect(result.outcome).toBe('preview');
      expect(translationOf(result)).toEqual([0, 0, 0]);
    }
  });

  it('R15 nothing happens without a selection, and axis keys do nothing while idle', () => {
    expect(run(makeView(false), [key('g')]).state).toEqual(IDLE);
    expect(run(makeView(), [key('x')]).state).toEqual(IDLE);
  });

  it('R15 another of G, S, R while transforming switches the operation, keeps the axis and restarts from the cursor', () => {
    const view = makeView(true, { x: 500, y: 320 });
    const started = run(makeView(), [key('g'), key('x'), at('move', 450, 300)]);
    const switched = run(view, [key('r')], started.state);
    expect(switched.state).toEqual({ phase: 'dragging', op: 'rotate', axis: 'x', start: { x: 500, y: 320 }, last: { x: 500, y: 320 } });
    expect(switched.outcome).toBe('preview');
    expect(switched.delta!.elements).toEqual(expect.arrayContaining([1])); // identity: the selection goes back to where it was
    expect(translationOf(switched)).toEqual([0, 0, 0]);
  });

  it('R15 an axis key sets the constraint, the same key clears it, another switches it', () => {
    expect(run(makeView(), [key('g'), key('x')]).state).toMatchObject({ axis: 'x' });
    expect(run(makeView(), [key('g'), key('x'), key('x')]).state).toMatchObject({ axis: null });
    expect(run(makeView(), [key('g'), key('x'), key('y')]).state).toMatchObject({ axis: 'y' });
  });

  it('R15 Esc cancels and returns to idle', () => {
    const result = run(makeView(), [key('g'), key('escape')]);
    expect(result.state).toEqual(IDLE);
    expect(result.outcome).toBe('cancel');
  });

  it('R15 moving the cursor previews live with no button held', () => {
    const result = run(makeView(), [key('g'), at('move', 480, 300)]);
    expect(result.state).toMatchObject({ phase: 'dragging', op: 'move', last: { x: 480, y: 300 } });
    expect(result.outcome).toBe('preview');
    expect(translationOf(result)[0]).toBeGreaterThan(0);
  });

  it('R15 the left button commits the last preview and returns to idle', () => {
    const result = run(makeView(), [key('g'), at('move', 500, 300), at('down', 500, 300)]);
    expect(result.state).toEqual(IDLE);
    expect(result.outcome).toBe('commit');
    expect(translationOf(result)[0]).toBeGreaterThan(0);
  });

  it('R15 Enter commits the last preview and returns to idle', () => {
    const result = run(makeView(), [key('g'), at('move', 500, 300), key('enter')]);
    expect(result.state).toEqual(IDLE);
    expect(result.outcome).toBe('commit');
    expect(translationOf(result)[0]).toBeGreaterThan(0);
  });

  it('R15 Esc cancels mid-move; an axis key mid-move re-aims the preview', () => {
    const view = makeView();
    const moving = run(view, [key('g'), at('move', 480, 330)]);
    expect(run(view, [key('escape')], moving.state)).toMatchObject({ state: IDLE, outcome: 'cancel' });
    const constrained = run(view, [key('x')], moving.state);
    expect(constrained.state).toMatchObject({ phase: 'dragging', axis: 'x' });
    expect(translationOf(constrained)[1]).toBeCloseTo(0, 6);
    expect(translationOf(constrained)[0]).toBeGreaterThan(0);
  });

  it('R15 the right and middle buttons are not part of the machine: a move or a key while idle does nothing', () => {
    expect(run(makeView(), [at('move', 10, 10), key('enter')]).outcome).toBe('none');
    expect(run(makeView(), [at('down', 10, 10)]).outcome).toBe('none');
  });
});

describe('R16 how the cursor drives each operation', () => {
  it('R16 move with no axis follows the cursor on the plane facing the camera', () => {
    const result = run(makeView(), [key('g'), at('move', 480, 240)]);
    const [x, y, z] = translationOf(result);
    expect(x).toBeGreaterThan(0);
    expect(y).toBeGreaterThan(0); // screen up is world up
    expect(z).toBeCloseTo(0, 5);
  });

  it('R16 move with an axis only moves along it', () => {
    const [x, y, z] = translationOf(run(makeView(), [key('g'), key('y'), at('move', 500, 200)]));
    expect(x).toBeCloseTo(0, 6);
    expect(z).toBeCloseTo(0, 6);
    expect(y).toBeGreaterThan(0);
  });

  it('R16 an axis pointing at the camera still moves', () => {
    const z = translationOf(run(makeView(), [key('g'), key('z'), at('move', 500, 300)]))[2]!;
    expect(Math.abs(z)).toBeGreaterThan(0.01);
  });

  it('R16 scale: moving up enlarges by exp(pixels / 200) and down shrinks', () => {
    const up = run(makeView(), [key('s'), at('move', 400, 100)]);
    expect(up.delta!.elements[0]).toBeCloseTo(Math.E, 5);
    expect(up.delta!.elements[5]).toBeCloseTo(Math.E, 5);
    const down = run(makeView(), [key('s'), at('move', 400, 500)]);
    expect(down.delta!.elements[0]).toBeCloseTo(1 / Math.E, 5);
  });

  it('R16 scale never goes below 0.01', () => {
    const result = run(makeView(true, { x: 400, y: 0 }), [key('s'), at('move', 400, 5000)]);
    expect(result.delta!.elements[0]).toBe(0.01);
  });

  it('R16 scale with an axis changes only that axis', () => {
    const result = run(makeView(), [key('s'), key('x'), at('move', 400, 100)]);
    expect(result.delta!.elements[0]).toBeCloseTo(Math.E, 5);
    expect(result.delta!.elements[5]).toBeCloseTo(1, 5);
    expect(result.delta!.elements[10]).toBeCloseTo(1, 5);
  });

  it('R16 rotate: moving right turns counter-clockwise on screen by 0.5 degree per pixel, left the other way', () => {
    const right = run(makeView(), [key('r'), at('move', 490, 300)]); // 90 px = 45 degrees
    const turned = new Vector3(1, 0, 0).applyMatrix4(right.delta!);
    expect(turned.x).toBeCloseTo(Math.SQRT1_2, 5);
    expect(turned.y).toBeCloseTo(Math.SQRT1_2, 5);
    const left = run(makeView(), [key('r'), at('move', 310, 300)]);
    expect(new Vector3(1, 0, 0).applyMatrix4(left.delta!).y).toBeLessThan(0);
  });

  it('R16 rotate with an axis turns about that world axis (right-handed)', () => {
    const result = run(makeView(), [key('r'), key('y'), at('move', 580, 300)]); // 180 px = 90 degrees about +Y
    const turned = new Vector3(1, 0, 0).applyMatrix4(result.delta!);
    expect(turned.z).toBeCloseTo(-1, 5);
  });

  it('R16 every operation acts about the pivot, not the origin', () => {
    const view = makeView();
    view.pivot.set(3, 2, 0);
    const result = run(view, [key('s'), at('move', 400, 100)]);
    expect(new Vector3(3, 2, 0).applyMatrix4(result.delta!).toArray()).toEqual([3, 2, 0].map((v) => expect.closeTo(v, 5)));
  });
});

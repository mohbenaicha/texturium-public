import { describe, expect, it } from 'vitest';
import { IDLE } from '../../../src/meshEdit/model/keyboardTransform';
import { describeTransformHint } from '../../../src/meshEdit/model/transformHint';

const running = (op: 'move' | 'rotate' | 'scale', axis: 'x' | 'y' | 'z' | null) => ({ phase: 'dragging', op, axis, start: { x: 0, y: 0 }, last: { x: 1, y: 1 } }) as const;

describe('R15 the hint line', () => {
  it('R15 says nothing while no keyboard transform runs', () => {
    expect(describeTransformHint(IDLE)).toBeNull();
  });

  it('R15 names the operation, the axis and the keys', () => {
    expect(describeTransformHint(running('move', 'x'))).toBe('Move X: move the mouse, click or Enter to apply, Esc to cancel; X, Y or Z limits it to an axis');
    expect(describeTransformHint(running('scale', null))).toMatch(/^Scale: move the mouse/);
  });

  it('R15 shows the letter of the key pressed: the scene depth axis (three Z) is called Y and the vertical axis (three Y) is called Z', () => {
    expect(describeTransformHint(running('rotate', 'z'))).toMatch(/^Rotate Y: /);
    expect(describeTransformHint(running('rotate', 'y'))).toMatch(/^Rotate Z: /);
  });
});

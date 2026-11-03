import type { TransformState } from './keyboardTransform';

const NAMES = { move: 'Move', rotate: 'Rotate', scale: 'Scale' } as const;
const LETTER_OF_AXIS = { x: 'X', y: 'Z', z: 'Y' } as const; // Blender's Z-up letters for three's axes

/** R15: the hint line for a keyboard transform ("Move X: move the mouse, click or Enter to apply, Esc to cancel"); null when none is running. */
export function describeTransformHint(state: TransformState): string | null {
  if (state.phase === 'idle') return null;
  const axis = state.axis ? ` ${LETTER_OF_AXIS[state.axis]}` : '';
  return `${NAMES[state.op]}${axis}: move the mouse, click or Enter to apply, Esc to cancel; X, Y or Z limits it to an axis`;
}

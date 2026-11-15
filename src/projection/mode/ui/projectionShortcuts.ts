import type { ShortcutSet } from '../../../viewport';

/** App/shortcuts R5: the keys of `handleModeKeys` and the hover gestures of `attachModePointer` (projection/mode R5, R9, R15, R23, R24, R25). */
export const PROJECTION_SHORTCUTS: ShortcutSet = {
  id: 'projection',
  entries: [
    { keys: 'Tab', action: 'Switch Brush and Layer' },
    { keys: 'A / S / E / R', action: 'Add, Remove, Equalise, Restore' },
    { keys: '1 - 6', action: 'Switch a layer (twice: flash its coverage)' },
    { keys: 'Shift + move', action: 'Brush size' },
    { keys: 'Alt + move', action: 'Strength and softness' },
    { keys: 'Ctrl + move', action: 'Layer weight (Layer mode)' },
    { keys: 'Ctrl + Z / Ctrl + Y', action: 'Undo / Redo' },
    { keys: 'Right-drag', action: 'Orbit' },
    { keys: 'Middle-drag', action: 'Pan' },
    { keys: 'Scroll', action: 'Zoom' },
  ],
};

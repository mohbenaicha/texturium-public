import type { ShortcutSet } from '../../viewport';

/** App/shortcuts R5: the keys and gestures of `bindViewportInput` (mesh edit R9, R14, R15). */
export const MESH_EDIT_SHORTCUTS: ShortcutSet = {
  id: 'meshEdit',
  entries: [
    { keys: 'Drag', action: 'Box or lasso select (B / L)' },
    { keys: 'Shift + drag', action: 'Add to the selection' },
    { keys: 'Alt + drag', action: 'Remove from the selection' },
    { keys: 'Ctrl + click', action: 'Hide or show one part' },
    { keys: 'G / S / R', action: 'Move, Scale, Rotate' },
    { keys: 'X / Y / Z', action: 'Lock an axis' },
    { keys: 'H', action: 'Hide the selection' },
    { keys: 'Alt + H', action: 'Show all' },
    { keys: 'Enter', action: 'Apply the transform' },
    { keys: 'Esc', action: 'Cancel, or leave' },
    { keys: 'Ctrl + Z / Ctrl + Y', action: 'Undo / Redo' },
    { keys: 'Right-drag', action: 'Orbit' },
    { keys: 'Scroll', action: 'Zoom' },
  ],
};

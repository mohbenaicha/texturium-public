import type { ShortcutEntry } from '../projection/mode';

// R31: every shortcut of the mesh edit mode, in the order shown. The input code (view/bindViewportInput.ts) handles them; Settings > Shortcuts lists them.
export const meshEditShortcuts: readonly ShortcutEntry[] = [
  { id: 'mesh-click', keys: 'Click', scope: 'mesh-edit', label: 'Select the element under the cursor; a click on the background clears the selection' },
  { id: 'mesh-shift-click', keys: 'Shift+click', scope: 'mesh-edit', label: 'Add the element to the selection, or remove it if it is already selected' },
  { id: 'mesh-ctrl-click', keys: 'Ctrl+click', scope: 'mesh-edit', label: 'Hide or show the element (the whole selection when the element is part of it)' },
  { id: 'mesh-drag', keys: 'Drag', scope: 'mesh-edit', label: 'Draw a box or a lasso (as chosen) and select every element it touches' },
  { id: 'mesh-shift-drag', keys: 'Shift+drag', scope: 'mesh-edit', label: 'Add the touched elements to the selection' },
  { id: 'mesh-alt-drag', keys: 'Alt+drag', scope: 'mesh-edit', label: 'Remove the touched elements from the selection' },
  { id: 'mesh-tool-box', keys: 'B', scope: 'mesh-edit', label: 'Box select' },
  { id: 'mesh-tool-lasso', keys: 'L', scope: 'mesh-edit', label: 'Lasso select' },
  { id: 'mesh-move', keys: 'G', scope: 'mesh-edit', label: 'Move the selection: move the mouse, click or Enter to apply' },
  { id: 'mesh-scale', keys: 'S', scope: 'mesh-edit', label: 'Scale the selection: move the mouse up to enlarge, down to shrink, click to apply' },
  { id: 'mesh-rotate', keys: 'R', scope: 'mesh-edit', label: 'Rotate the selection: move the mouse right for one way, left for the other, click to apply' },
  { id: 'mesh-axis', keys: 'X / Y / Z', scope: 'mesh-edit', label: 'While G, S or R is active: limit it to that axis; press the same key again to free it' },
  { id: 'mesh-hide', keys: 'H', scope: 'mesh-edit', label: 'Hide the selection' },
  { id: 'mesh-show-all', keys: 'Alt+H', scope: 'mesh-edit', label: 'Show every hidden element' },
  { id: 'mesh-escape', keys: 'Esc', scope: 'mesh-edit', label: 'Cancel a move, scale or rotate; otherwise apply the edits and close the mode' },
  { id: 'mesh-undo', keys: 'Ctrl+Z / Cmd+Z', scope: 'mesh-edit', label: 'Undo' },
  { id: 'mesh-redo', keys: 'Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y', scope: 'mesh-edit', label: 'Redo' },
];

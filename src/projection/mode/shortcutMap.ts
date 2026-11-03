export type ShortcutScope = 'projection' | 'brush' | 'layer' | 'viewport' | 'mesh-edit'; // 'mesh-edit' entries live in meshEdit/shortcutTable.ts

export interface ShortcutEntry {
  id: string; // 'toggle-mode', 'op-add', 'brush-size-drag', ...
  keys: string; // 'Tab', 'A', 'Shift+move left/right', 'Ctrl+move'
  scope: ShortcutScope;
  label: string;
}

// The one table of every shortcut: read by the key handler's tests, the toolbar tooltips and Settings > Shortcuts (mode decision 4).
// Order is the order shown. It lists what a user can press; the handlers themselves live in input/.
export const shortcutEntries: readonly ShortcutEntry[] = [
  { id: 'toggle-mode', keys: 'Tab', scope: 'projection', label: 'Switch between Brush and Layer mode' },
  { id: 'layer-flash', keys: '1-6', scope: 'projection', label: 'Switch a layer on or off; press the same key twice quickly to flash it' },
  { id: 'undo', keys: 'Ctrl+Z / Cmd+Z', scope: 'projection', label: 'Undo' },
  { id: 'redo', keys: 'Ctrl+Shift+Z / Cmd+Shift+Z / Ctrl+Y', scope: 'projection', label: 'Redo' },
  { id: 'op-add', keys: 'A', scope: 'brush', label: 'Add' },
  { id: 'op-remove', keys: 'S', scope: 'brush', label: 'Remove' },
  { id: 'op-equalize', keys: 'E', scope: 'brush', label: 'Equalize' },
  { id: 'op-restore', keys: 'R', scope: 'brush', label: 'Restore' },
  { id: 'brush-size-drag', keys: 'Shift+move left/right', scope: 'brush', label: 'Hold Shift and move the mouse (no button): brush size' },
  { id: 'brush-strength-softness-drag', keys: 'Alt+move', scope: 'brush', label: 'Hold Alt and move the mouse (no button): brush strength on one axis, softness on the other' },
  { id: 'op-add-remove', keys: 'A', scope: 'layer', label: 'Add/Remove' },
  { id: 'op-equalize-layer', keys: 'E', scope: 'layer', label: 'Equalize' },
  { id: 'layer-drag', keys: 'Ctrl+move', scope: 'layer', label: 'Hold Ctrl and move the mouse (no button): right adds or equalizes the active layers, left removes or restores toward the default' },
  { id: 'viewport-orbit', keys: 'Right drag', scope: 'viewport', label: 'Orbit' },
  { id: 'viewport-pan', keys: 'Middle drag', scope: 'viewport', label: 'Pan' },
  { id: 'viewport-zoom', keys: 'Scroll', scope: 'viewport', label: 'Zoom' },
];

export function findShortcut(id: string): ShortcutEntry | null {
  return shortcutEntries.find((entry) => entry.id === id) ?? null;
}

export function shortcutsForScope(scope: ShortcutScope): ShortcutEntry[] {
  return shortcutEntries.filter((entry) => entry.scope === scope);
}

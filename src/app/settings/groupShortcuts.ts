import type { ShortcutEntry, ShortcutScope } from '../../projection/mode';

export interface ShortcutGroup {
  heading: string;
  entries: ShortcutEntry[];
}

const GROUPS: { heading: string; scope: ShortcutScope }[] = [
  { heading: 'Viewport', scope: 'viewport' },
  { heading: 'Projection mode (both modes)', scope: 'projection' },
  { heading: 'Brush mode', scope: 'brush' },
  { heading: 'Layer mode', scope: 'layer' },
];

/** Settings R9: the shortcut table as the four groups of the Shortcuts section, always in this order; a group with no entries is kept, empty. */
export function groupShortcuts(entries: readonly ShortcutEntry[]): ShortcutGroup[] {
  return GROUPS.map(({ heading, scope }) => ({ heading, entries: entries.filter((entry) => entry.scope === scope) }));
}

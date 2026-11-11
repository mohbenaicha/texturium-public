import { meshEditShortcuts } from '../../meshEdit/shortcutTable';
import { shortcutEntries, type ShortcutEntry } from '../../projection/mode';
import { ShortcutsSection } from '../../shell';
import { groupShortcuts } from './groupShortcuts';

// Settings R9: every shortcut of the projection app, generated from its one shortcut table.
export function ProjectShortcutsSection({ entries = [...shortcutEntries, ...meshEditShortcuts] }: { entries?: readonly ShortcutEntry[] }): React.JSX.Element {
  return <ShortcutsSection groups={groupShortcuts(entries)} />;
}

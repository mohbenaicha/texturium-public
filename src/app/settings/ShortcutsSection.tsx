import { meshEditShortcuts } from '../../meshEdit/shortcutTable';
import { shortcutEntries, type ShortcutEntry } from '../../projection/mode';
import { groupShortcuts } from './groupShortcuts';
import { SettingsGroup } from './SettingsGroup';
import { SettingsPage } from './SettingsPage';
import './SettingsSections.css';

// Settings R9: every keyboard and drag shortcut, read-only, grouped; it is generated from the one shortcut table.
export function ShortcutsSection({ entries = [...shortcutEntries, ...meshEditShortcuts] }: { entries?: readonly ShortcutEntry[] }): React.JSX.Element {
  return (
    <SettingsPage title="Shortcuts" description="Every keyboard and mouse shortcut. This list only shows them; it cannot change them.">
      {groupShortcuts(entries).map((group) => (
        <SettingsGroup key={group.heading} title={group.heading}>
          <ul className="shortcut-list">
            {group.entries.map((entry) => (
              <li key={entry.id} className="shortcut-row">
                <kbd className="shortcut-row__keys">{entry.keys}</kbd>
                <span>{entry.label}</span>
              </li>
            ))}
          </ul>
        </SettingsGroup>
      ))}
    </SettingsPage>
  );
}

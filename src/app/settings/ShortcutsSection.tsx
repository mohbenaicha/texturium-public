import { shortcutEntries, type ShortcutEntry } from '../../projection/mode';
import { groupShortcuts } from './groupShortcuts';
import './SettingsSections.css';

// Settings R9: every keyboard and drag shortcut, read-only, grouped; it is generated from the one shortcut table.
export function ShortcutsSection({ entries = shortcutEntries }: { entries?: readonly ShortcutEntry[] }): React.JSX.Element {
  return (
    <section aria-labelledby="shortcuts-title">
      <h2 className="settings-view__heading" id="shortcuts-title">
        Shortcuts
      </h2>
      {groupShortcuts(entries).map((group) => (
        <div key={group.heading} className="settings-group">
          <h3 className="settings-group__heading">{group.heading}</h3>
          <ul className="settings-group__rows">
            {group.entries.map((entry) => (
              <li key={entry.id} className="shortcut-row">
                <kbd className="shortcut-row__keys">{entry.keys}</kbd>
                <span>{entry.label}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

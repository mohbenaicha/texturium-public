// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { groupShortcuts } from '../../../src/app/settings/groupShortcuts';
import { ProjectShortcutsSection as ShortcutsSection } from '../../../src/app/settings/ProjectShortcutsSection';
import { meshEditShortcuts } from '../../../src/meshEdit/shortcutTable';
import { shortcutEntries, type ShortcutEntry } from '../../../src/projection/mode';

afterEach(cleanup);

describe('groupShortcuts', () => {
  it('settings R9 mesh-edit R31 gives the five groups in order with every table entry exactly once', () => {
    const all = [...shortcutEntries, ...meshEditShortcuts];
    const groups = groupShortcuts(all);
    expect(groups.map((group) => group.heading)).toEqual(['Viewport', 'Projection mode (both modes)', 'Brush mode', 'Layer mode', 'Mesh edit mode']);
    expect(groups.flatMap((group) => group.entries.map((entry) => entry.id)).sort()).toEqual(all.map((entry) => entry.id).sort());
    expect(groups[0]?.entries.every((entry) => entry.scope === 'viewport')).toBe(true);
    expect(groups[2]?.entries.every((entry) => entry.scope === 'brush')).toBe(true);
  });

  it('settings R9 keeps a group that has no entries, with an empty list', () => {
    const onlyBrush: ShortcutEntry[] = [{ id: 'op-add', keys: 'A', scope: 'brush', label: 'Add' }];
    const groups = groupShortcuts(onlyBrush);
    expect(groups.map((group) => group.entries.length)).toEqual([0, 0, 1, 0, 0]);
  });
});

describe('ShortcutsSection', () => {
  it('settings R9 shows one row per table entry under its group heading, with its keys and what it does', () => {
    render(<ShortcutsSection />);
    for (const heading of ['Viewport', 'Projection mode (both modes)', 'Brush mode', 'Layer mode', 'Mesh edit mode']) expect(screen.getByRole('heading', { name: heading })).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(shortcutEntries.length + meshEditShortcuts.length);
    const undo = shortcutEntries.find((entry) => entry.id === 'undo')!;
    const projection = screen.getByRole('heading', { name: 'Projection mode (both modes)' }).parentElement!;
    const row = within(projection).getByText(undo.label).closest('li')!;
    expect(within(row).getByText(undo.keys)).toBeTruthy();
  });

  it('settings R20 the Shortcuts page has no description line', () => {
    render(<ShortcutsSection />);
    expect(screen.getByRole('region', { name: 'Shortcuts' }).querySelector('.settings-page__description')).toBeNull();
    expect(screen.queryByText(/This list only shows them/)).toBeNull();
  });

  it('mesh-edit R31 lists the mesh edit shortcuts under their own heading', () => {
    render(<ShortcutsSection />);
    const group = screen.getByRole('heading', { name: 'Mesh edit mode' }).parentElement!;
    expect(within(group).getAllByRole('listitem')).toHaveLength(meshEditShortcuts.length);
    expect(within(group).getByText('Ctrl+click')).toBeTruthy();
  });

  it('settings R9 a new entry in the table appears without another edit', () => {
    const extra: ShortcutEntry = { id: 'new-one', keys: 'Q', scope: 'layer', label: 'A brand new shortcut' };
    render(<ShortcutsSection entries={[...shortcutEntries, extra]} />);
    const layer = screen.getByRole('heading', { name: 'Layer mode' }).parentElement!;
    expect(within(layer).getByText('A brand new shortcut')).toBeTruthy();
  });
});

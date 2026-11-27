// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SavedSetsList } from '../../../src/app/host/SavedSetsList';
import type { SavedSetRow } from '../../../src/app/host/loadSavedSetRows';
import type { SavedSetRecord } from '../../../src/projects/records/savedSetRecord';

afterEach(cleanup);

const row = (id: string, prompt: string, status: SavedSetRecord['status'] = 'ready'): SavedSetRow => ({
  ok: true,
  set: { id, createdAt: '2026-10-19T10:30:00.000Z', prompt, status } as SavedSetRecord,
});

describe('SavedSetsList (mode R31)', () => {
  it('R31 an empty project says how to make a set', () => {
    render(<SavedSetsList rows={[]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('No projection sets yet. Use Generate.')).toBeTruthy();
  });

  it('R31 a row shows the date and the prompt, and Enter opens that set', () => {
    const onEnter = vi.fn();
    render(<SavedSetsList rows={[row('a', 'a rusty helmet'), row('b', 'a clean helmet')]} disabledReason={null} enterError={null} onEnter={onEnter} onDelete={vi.fn()} />);
    expect(screen.getByText('a rusty helmet')).toBeTruthy();
    expect(document.querySelector('time')?.getAttribute('datetime')).toBe('2026-10-19T10:30:00.000Z');
    fireEvent.click(screen.getAllByRole('button', { name: 'Enter' })[1]!);
    expect(onEnter).toHaveBeenCalledWith('b');
  });

  it('R31 only a set that needs it carries "Needs re-bake"', () => {
    render(<SavedSetsList rows={[row('a', 'one'), row('b', 'two', 'needs-rebake')]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getAllByText('Needs re-bake')).toHaveLength(1);
  });

  it('R31 an unreadable set shows its message and has no Enter, while the others still list', () => {
    render(<SavedSetsList rows={[row('a', 'one'), { ok: false, setId: 'x', message: 'This set is damaged.' }]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('This set is damaged.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Enter' })).toHaveLength(1);
  });

  it('R31 a failed entry shows its message in the tab', () => {
    render(<SavedSetsList rows={[row('a', 'one')]} disabledReason={null} enterError="The image of this projection set is missing." onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe('The image of this projection set is missing.');
  });

  it('R35 every row, an unreadable one too, has a Delete set button next to Enter', () => {
    render(<SavedSetsList rows={[row('a', 'one'), { ok: false, setId: 'x', message: 'This set is damaged.' }]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getAllByRole('button', { name: 'Delete set' })).toHaveLength(2);
  });

  it('R35 Delete set asks first: the dialog names the set by date and prompt, nothing is deleted, and Cancel closes it', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn(async () => undefined);
    render(<SavedSetsList rows={[row('a', 'a rusty helmet')]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={onDelete} />);
    await user.click(screen.getByRole('button', { name: 'Delete set' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete this projection set?' });
    expect(dialog.textContent).toContain('a rusty helmet');
    expect(dialog.textContent).toContain(new Date('2026-10-19T10:30:00.000Z').toLocaleString());
    expect(dialog.textContent).toContain('cannot be undone');
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('R35 Delete in the dialog deletes that set once, the dialog cannot be dismissed while it works, and it closes when done', async () => {
    const user = userEvent.setup();
    let finish: () => void = () => undefined;
    const onDelete = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
    render(<SavedSetsList rows={[row('a', 'one'), row('b', 'two')]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={onDelete} />);
    await user.click(screen.getAllByRole('button', { name: 'Delete set' })[1]!);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith('b');
    await user.keyboard('{Escape}');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    finish();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('R35 Escape cancels an idle dialog and the focus returns to the Delete set button that opened it', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn();
    render(<SavedSetsList rows={[row('a', 'one'), row('b', 'two')]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={onDelete} />);
    const opener = screen.getAllByRole('button', { name: 'Delete set' })[1]!;
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(opener);
    expect(onDelete).not.toHaveBeenCalled();
  });

  it('R35 after a delete the focus goes to the Delete set button now at that position, the last row\'s when the last row went, or the list when none is left', async () => {
    const user = userEvent.setup();
    // like the host: the rows are read again before the delete settles
    function Host(): React.JSX.Element {
      const [rows, setRows] = useState([row('a', 'one'), row('b', 'two'), row('c', 'three')]);
      const onDelete = async (setId: string): Promise<void> => setRows((current) => current.filter((item) => item.ok && item.set.id !== setId));
      return <SavedSetsList rows={rows} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={onDelete} />;
    }
    render(<Host />);
    const deleteButtons = (): HTMLElement[] => screen.getAllByRole('button', { name: 'Delete set' });
    await user.click(deleteButtons()[1]!);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(document.activeElement).toBe(deleteButtons()[1])); // 'c' moved up to the position of 'b'

    await user.click(deleteButtons()[1]!);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(document.activeElement).toBe(deleteButtons()[0])); // the last row went: the new last row

    await user.click(deleteButtons()[0]!);
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(document.activeElement).toBe(document.querySelector('.saved-sets__rows')));
  });

  it('R35 a reason disables every Delete set like Enter', () => {
    render(<SavedSetsList rows={[row('a', 'one')]} disabledReason="Wait for the current task to finish." enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect((screen.getByRole('button', { name: 'Delete set' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('R33 a reason disables every Enter and is shown', () => {
    const onEnter = vi.fn();
    render(<SavedSetsList rows={[row('a', 'one'), row('b', 'two')]} disabledReason="This project is open in another tab." enterError={null} onEnter={onEnter} onDelete={vi.fn()} />);
    const buttons = screen.getAllByRole('button', { name: 'Enter' });
    expect(buttons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText('This project is open in another tab.')).toBeTruthy();
    fireEvent.click(buttons[0]!);
    expect(onEnter).not.toHaveBeenCalled();
  });
});

describe('SavedSetsList mask rows (mask-mode R1)', () => {
  const maskRow = (id: string, count: number): SavedSetRow => ({
    ok: true,
    set: { id, createdAt: '2026-10-19T10:30:00.000Z', prompt: 'p', status: 'ready', kind: 'mask', maskPlan: { components: Array.from({ length: count }, () => ({})) } } as unknown as SavedSetRecord,
  });

  it('mask-mode R1 a mask set row carries a Mask tag and its component count; an albedo row carries neither', () => {
    render(<SavedSetsList rows={[maskRow('m', 5), row('a', 'albedo set')]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getAllByText('Mask')).toHaveLength(1);
    expect(screen.getByText('5 materials')).toBeTruthy();
  });

  it('mode R31 mask-mode R1 a mask row reads date, prompt, Mask tag, material count, then Needs re-bake', () => {
    const base = maskRow('m', 3);
    const stale = { ok: true, set: { ...(base as { set: SavedSetRecord }).set, status: 'needs-rebake' } } as SavedSetRow;
    render(<SavedSetsList rows={[stale]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    const words = [...document.querySelector('.saved-sets__text')!.children].map((child) => child.textContent);
    expect(words).toEqual([new Date('2026-10-19T10:30:00.000Z').toLocaleString(), 'p', 'Mask', '3 materials', 'Needs re-bake']);
  });

  const spans = (): [string, string | null][] => [...document.querySelectorAll('.saved-sets__text > span')].map((span) => [span.className, span.textContent]);

  it('mask-mode R1 a mask row adds two spans, the tag and the count, each with its own class; an albedo row adds none', () => {
    render(<SavedSetsList rows={[maskRow('m', 2)]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(spans()).toEqual([['saved-sets__prompt', 'p'], ['saved-sets__mark', 'Mask'], ['saved-sets__count', '2 materials']]);
    cleanup();
    render(<SavedSetsList rows={[row('a', 'albedo set')]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(spans()).toEqual([['saved-sets__prompt', 'albedo set']]);
  });

  it('mask-mode R1 a mask row with no plan reads "0 materials"', () => {
    const planless = { ok: true, set: { id: 'm', createdAt: '2026-10-19T10:30:00.000Z', prompt: 'p', status: 'ready', kind: 'mask' } as SavedSetRecord } as SavedSetRow;
    render(<SavedSetsList rows={[planless]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('0 materials')).toBeTruthy();
  });

  it('mask-mode R1 two components read "2 materials"', () => {
    render(<SavedSetsList rows={[maskRow('m', 2)]} disabledReason={null} enterError={null} onEnter={vi.fn()} onDelete={vi.fn()} />);
    expect(screen.getByText('2 materials')).toBeTruthy();
  });
});

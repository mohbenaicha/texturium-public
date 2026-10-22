// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
    render(<SavedSetsList rows={[]} disabledReason={null} enterError={null} onEnter={vi.fn()} />);
    expect(screen.getByText('No projection sets yet. Use Generate.')).toBeTruthy();
  });

  it('R31 a row shows the date and the prompt, and Enter opens that set', () => {
    const onEnter = vi.fn();
    render(<SavedSetsList rows={[row('a', 'a rusty helmet'), row('b', 'a clean helmet')]} disabledReason={null} enterError={null} onEnter={onEnter} />);
    expect(screen.getByText('a rusty helmet')).toBeTruthy();
    expect(document.querySelector('time')?.getAttribute('datetime')).toBe('2026-10-19T10:30:00.000Z');
    fireEvent.click(screen.getAllByRole('button', { name: 'Enter' })[1]!);
    expect(onEnter).toHaveBeenCalledWith('b');
  });

  it('R31 only a set that needs it carries "Needs re-bake"', () => {
    render(<SavedSetsList rows={[row('a', 'one'), row('b', 'two', 'needs-rebake')]} disabledReason={null} enterError={null} onEnter={vi.fn()} />);
    expect(screen.getAllByText('Needs re-bake')).toHaveLength(1);
  });

  it('R31 an unreadable set shows its message and has no Enter, while the others still list', () => {
    render(<SavedSetsList rows={[row('a', 'one'), { ok: false, setId: 'x', message: 'This set is damaged.' }]} disabledReason={null} enterError={null} onEnter={vi.fn()} />);
    expect(screen.getByText('This set is damaged.')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Enter' })).toHaveLength(1);
  });

  it('R31 a failed entry shows its message in the tab', () => {
    render(<SavedSetsList rows={[row('a', 'one')]} disabledReason={null} enterError="The image of this projection set is missing." onEnter={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toBe('The image of this projection set is missing.');
  });

  it('R33 a reason disables every Enter and is shown', () => {
    const onEnter = vi.fn();
    render(<SavedSetsList rows={[row('a', 'one'), row('b', 'two')]} disabledReason="This project is open in another tab." enterError={null} onEnter={onEnter} />);
    const buttons = screen.getAllByRole('button', { name: 'Enter' });
    expect(buttons.every((button) => (button as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByText('This project is open in another tab.')).toBeTruthy();
    fireEvent.click(buttons[0]!);
    expect(onEnter).not.toHaveBeenCalled();
  });
});

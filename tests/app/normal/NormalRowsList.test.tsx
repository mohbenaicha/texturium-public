// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NormalRowsList } from '../../../src/app/normal/NormalRowsList';
import type { NormalRowView } from '../../../src/app/normal/useNormalReauthor';

afterEach(cleanup);

const row = (over: Partial<NormalRowView> = {}): NormalRowView => ({ pictureId: 'n1', createdAt: '2026-11-24T10:00:00.000Z', inUse: true, disabledReason: null, ...over });

describe('NormalRowsList (normal-reauthor R1, R2)', () => {
  it('normal-reauthor R1 shows nothing without a normal map', () => {
    const { container } = render(<NormalRowsList rows={[]} onEnter={vi.fn()} />);
    expect(container.textContent).toBe('');
  });

  it('normal-reauthor R1 a row says "Normal map", its time, and "In use" or "Previously generated"', () => {
    render(<NormalRowsList rows={[row({ pictureId: 'a', inUse: true }), row({ pictureId: 'b', inUse: false })]} onEnter={vi.fn()} />);
    expect(screen.getAllByText('Normal map')).toHaveLength(2);
    expect(screen.getByText('In use')).toBeTruthy();
    expect(screen.getByText('Previously generated')).toBeTruthy();
    expect(document.querySelectorAll('time')).toHaveLength(2);
  });

  it('normal-reauthor R2 Enter opens the row\'s picture', () => {
    const onEnter = vi.fn();
    render(<NormalRowsList rows={[row({ pictureId: 'n7' })]} onEnter={onEnter} />);
    fireEvent.click(screen.getByRole('button', { name: 'Enter' }));
    expect(onEnter).toHaveBeenCalledWith('n7');
  });

  it('normal-reauthor R2 a refused row has Enter off, with the reason as its description', () => {
    render(<NormalRowsList rows={[row({ disabledReason: 'Close the normal panel first.' })]} onEnter={vi.fn()} />);
    const enter = screen.getByRole('button', { name: 'Enter' }) as HTMLButtonElement;
    expect(enter.disabled).toBe(true);
    expect(enter.getAttribute('aria-description')).toBe('Close the normal panel first.');
  });
});

// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HostMessage } from '../../../src/app/host/HostMessage';
import type { LeaveFailure } from '../../../src/app/host/hostState';

afterEach(cleanup);

const failure: LeaveFailure = { kind: 'exit', error: { category: 'storage-failed', retryable: true, message: 'There is not enough space to save.' } };

describe('HostMessage (mode R32)', () => {
  it('R32 shows nothing without a failure', () => {
    const { container } = render(<HostMessage failure={null} onRetry={vi.fn()} onDiscard={vi.fn()} />);
    expect(container.textContent).toBe('');
  });

  it('R32 the message is an alert with Retry', () => {
    const onRetry = vi.fn();
    render(<HostMessage failure={failure} onRetry={onRetry} onDiscard={vi.fn()} />);
    expect(screen.getByRole('alert').textContent).toContain('There is not enough space to save.');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('R32 "Leave without saving" asks first, and only the confirmation discards', () => {
    const onDiscard = vi.fn();
    render(<HostMessage failure={failure} onRetry={vi.fn()} onDiscard={onDiscard} />);
    fireEvent.click(screen.getByRole('button', { name: 'Leave without saving' }));
    expect(onDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Leave without saving' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'Leave without saving' }).at(-1)!);
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});

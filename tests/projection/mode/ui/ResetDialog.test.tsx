// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ResetDialog } from '../../../../src/projection/mode/ui/ResetDialog';

afterEach(cleanup);

function open(activeLayerCount: number) {
  const handlers = { onResetActive: vi.fn(), onResetAll: vi.fn(), onCancel: vi.fn() };
  render(<ResetDialog open activeLayerCount={activeLayerCount} {...handlers} />);
  return handlers;
}

describe('ResetDialog', () => {
  it('R14 it warns that layer values and brush paint go back to the defaults, and offers both scopes', () => {
    open(2);
    expect(screen.getByRole('dialog', { name: 'Reset blend' })).toBeTruthy();
    expect(screen.getByText(/every blend change/i).textContent).toMatch(/layer values and brush paint/i);
    expect(screen.getByRole('button', { name: 'Reset active layers (2)' })).toHaveProperty('disabled', false);
    expect(screen.getByRole('button', { name: 'Reset all layers' })).toHaveProperty('disabled', false);
  });

  it('R14 each scope button calls its own handler, and Cancel only cancels', () => {
    const handlers = open(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reset active layers (1)' }));
    expect(handlers.onResetActive).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Reset all layers' }));
    expect(handlers.onResetAll).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(handlers.onCancel).toHaveBeenCalledTimes(1);
  });

  it('R14 with no active layer the active-layers scope is unavailable and says why', () => {
    open(0);
    expect(screen.getByRole('button', { name: /Reset active layers/ })).toHaveProperty('disabled', true);
    expect(screen.getByText(/no layer is active/i)).toBeTruthy();
  });

  it('R14 Cancel has the focus when the dialog opens, so Enter cannot reset by accident', () => {
    open(3);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Cancel' }));
  });

  it('R14 it renders nothing while closed', () => {
    render(<ResetDialog open={false} activeLayerCount={1} onResetActive={vi.fn()} onResetAll={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

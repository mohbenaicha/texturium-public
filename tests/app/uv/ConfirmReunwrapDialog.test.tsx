// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfirmReunwrapDialog } from '../../../src/app/uv/ConfirmReunwrapDialog';

afterEach(cleanup);

describe('ConfirmReunwrapDialog', () => {
  it('R7 closed, it shows nothing', () => {
    render(<ConfirmReunwrapDialog open={false} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('R7 open, it warns that baked textures are cleared and every set has to be baked again', () => {
    render(<ConfirmReunwrapDialog open onCancel={vi.fn()} onConfirm={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Re-unwrap this model?' });
    expect(within(dialog).getByText(/Baked textures are cleared and every projection set has to be baked again/)).toBeTruthy();
  });

  it('R7 only Re-unwrap confirms; Cancel and Escape decline', async () => {
    const onCancel = vi.fn();
    const onConfirm = vi.fn();
    render(<ConfirmReunwrapDialog open onCancel={onCancel} onConfirm={onConfirm} />);
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await userEvent.keyboard('{Escape}');
    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onConfirm).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Re-unwrap' }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});

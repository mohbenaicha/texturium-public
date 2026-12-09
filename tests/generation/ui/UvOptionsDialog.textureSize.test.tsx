// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UvOptionsDialog } from '../../../src/generation/ui/UvOptionsDialog';

afterEach(cleanup);

const open = (extra: { textureSizePx?: 512 | 1024 | 2048 | 4096 | 8192; maxTextureSize?: number } = {}) => {
  const props = { onCancel: vi.fn(), onConfirm: vi.fn() };
  render(<UvOptionsDialog open {...props} {...extra} />);
  return props;
};
const select = (): HTMLElement => screen.getByRole('combobox', { name: 'Texture size' });
const confirm = (): void => void fireEvent.click(screen.getByRole('button', { name: 'Generate UV' }));
const offered = (): (string | undefined)[] => {
  fireEvent.click(select());
  return screen.getAllByRole('option').map((option) => option.textContent?.split(' ')[0]);
};

describe('UvOptionsDialog texture size (projects R18)', () => {
  it('projects R18 starts at the project size and passes it on', () => {
    const { onConfirm } = open({ textureSizePx: 1024 });
    expect(select().textContent).toMatch(/1K/);
    confirm();
    expect(onConfirm).toHaveBeenCalledWith({ resolution: 1024, paddingTexels: 3 });
  });

  it('projects R18 offers no size above the device maximum', () => {
    open({ maxTextureSize: 4096 });
    expect(offered()).toEqual(['512', '1K', '2K', '4K']);
  });

  it('projects R18 warns at 4K and names the risk at 8K', () => {
    open({ maxTextureSize: 16384 });
    expect(screen.queryByText(/memory/)).toBeNull();
    fireEvent.click(select());
    fireEvent.click(screen.getByRole('option', { name: /^4K/ }));
    expect(screen.getByText(/more memory/)).toBeTruthy();
    fireEvent.click(select());
    fireEvent.click(screen.getByRole('option', { name: /^8K/ }));
    expect(screen.getByText(/^Risk:/)).toBeTruthy();
  });

  it('projects R18 a click outside does not close it; Escape does', () => {
    const { onCancel } = open();
    fireEvent.pointerDown(document.body);
    fireEvent.mouseDown(document.body);
    fireEvent.click(document.body);
    expect(onCancel).not.toHaveBeenCalled();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

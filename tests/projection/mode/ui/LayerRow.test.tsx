// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LayerRow } from '../../../../src/projection/mode/ui/LayerRow';

afterEach(cleanup);

const row = (patch: Partial<Parameters<typeof LayerRow>[0]> = {}) => (
  <ul>
    <LayerRow layer={2} name="Camera 3" thumbnailUrl={null} active={false} value={0.5} disabled={false} onToggle={vi.fn()} {...patch} />
  </ul>
);

describe('LayerRow', () => {
  it('R4 it shows the layer number from 1, its name, and the weight to two decimals', () => {
    render(row({ value: 0.456 }));
    const toggle = screen.getByRole('button');
    expect(toggle.textContent).toBe('3Camera 3');
    expect(screen.getByRole('meter', { name: 'Camera 3 weight' }).textContent).toBe('0.46');
  });

  it('R4 a layer with a picture shows it and one without gets a plain box', () => {
    const { container } = render(row({ thumbnailUrl: 'blob:camera-3' }));
    expect(container.querySelector('img')?.getAttribute('src')).toBe('blob:camera-3');
    expect(screen.queryByTestId('layer-thumbnail-placeholder')).toBeNull();
    cleanup();
    render(row());
    expect(screen.getByTestId('layer-thumbnail-placeholder')).toBeTruthy();
  });

  it('R19 the button shows whether the layer is active and pressing it asks to switch the layer', async () => {
    const onToggle = vi.fn();
    const { rerender } = render(row({ onToggle }));
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('false');
    await userEvent.click(screen.getByRole('button'));
    expect(onToggle).toHaveBeenCalledOnce();
    rerender(row({ onToggle, active: true }));
    expect(screen.getByRole('button').getAttribute('aria-pressed')).toBe('true');
  });

  it('R19 a disabled row cannot be pressed', async () => {
    const onToggle = vi.fn();
    render(row({ onToggle, disabled: true }));
    await userEvent.click(screen.getByRole('button'));
    expect(onToggle).not.toHaveBeenCalled();
  });

  it('R4 the weight meter is a bar between 0 and 1, and a value outside that range or not a number is drawn at the nearest end', () => {
    const { rerender } = render(row({ value: 1.7 }));
    const meter = (): HTMLElement => screen.getByRole('meter');
    expect(meter().getAttribute('aria-valuenow')).toBe('1');
    expect(meter().textContent).toBe('1.00');
    rerender(row({ value: -0.3 }));
    expect(meter().getAttribute('aria-valuenow')).toBe('0');
    rerender(row({ value: Number.NaN }));
    expect(meter().getAttribute('aria-valuenow')).toBe('0');
    expect(meter().textContent).toBe('0.00');
  });
});

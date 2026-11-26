// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrushSliders } from '../../../../src/projection/mode/ui/BrushSliders';

afterEach(cleanup);

const brush = { sizePx: 60, strength: 60, softness: 0.5, maxAngleDeg: 90 };

describe('BrushSliders', () => {
  it('R8 it shows Size, Strength and Softness with their values', () => {
    render(<BrushSliders brush={brush} onChange={vi.fn()} />);
    expect(screen.getByRole('slider', { name: 'Size' })).toHaveProperty('value', '60');
    expect(screen.getByRole('slider', { name: 'Strength' })).toHaveProperty('value', '60');
    expect(screen.getByRole('slider', { name: 'Softness' })).toHaveProperty('value', '50'); // percent
  });

  it('R8 the numbers beside the sliders are whole numbers even when a drag left fractions in the values', () => {
    render(<BrushSliders brush={{ sizePx: 127.69232177734375, strength: 60.5, softness: 0.4949, maxAngleDeg: 90 }} onChange={vi.fn()} />);
    expect(screen.getByText('128 px')).toBeTruthy();
    expect(screen.getByText('61')).toBeTruthy();
    expect(screen.getByText('49%')).toBeTruthy();
  });

  it('R8 moving a slider reports a patch in the store\'s units: pixels, 1-100 and 0-1', () => {
    const onChange = vi.fn();
    render(<BrushSliders brush={brush} onChange={onChange} />);
    fireEvent.change(screen.getByRole('slider', { name: 'Size' }), { target: { value: '120' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Strength' }), { target: { value: '25' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Softness' }), { target: { value: '80' } });
    expect(onChange.mock.calls).toEqual([[{ sizePx: 120 }], [{ strength: 25 }], [{ softness: 0.8 }]]);
  });

  it('R8 the sliders cover Size 5-300, Strength 1-100 and Softness 0-100', () => {
    render(<BrushSliders brush={brush} onChange={vi.fn()} />);
    const range = (name: string): [string, string] => {
      const slider = screen.getByRole('slider', { name }) as HTMLInputElement;
      return [slider.min, slider.max];
    };
    expect([range('Size'), range('Strength'), range('Softness')]).toEqual([['5', '300'], ['1', '100'], ['0', '100']]);
  });

  it('R28 disabled sliders cannot be moved', () => {
    render(<BrushSliders brush={brush} onChange={vi.fn()} disabled />);
    for (const name of ['Size', 'Strength', 'Softness']) expect(screen.getByRole('slider', { name })).toHaveProperty('disabled', true);
  });
});

describe('BrushSliders in a mask set (mask-mode R5, R7)', () => {
  it('mask-mode R5 Strength and Softness are not shown (Fill gaps takes their place); Size works', () => {
    const onChange = vi.fn();
    render(<BrushSliders brush={{ sizePx: 60, strength: 20, softness: 0.8, maxAngleDeg: 90 }} kind="mask" onChange={onChange} />);
    expect(screen.queryByRole('slider', { name: 'Strength' })).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Softness' })).toBeNull();
    expect((screen.getByRole('slider', { name: 'Size' }) as HTMLInputElement).disabled).toBe(false);
    fireEvent.change(screen.getByRole('slider', { name: 'Size' }), { target: { value: '90' } });
    expect(onChange).toHaveBeenCalledWith({ sizePx: 90 });
  });
});

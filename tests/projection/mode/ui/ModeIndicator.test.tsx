// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModeIndicator } from '../../../../src/projection/mode/ui/ModeIndicator';

afterEach(cleanup);

describe('ModeIndicator', () => {
  it('R6 it shows Brush and Layer with the current mode selected, and follows a change of mode', () => {
    const { rerender } = render(<ModeIndicator mode="brush" onChange={vi.fn()} />);
    expect(screen.getByRole('radio', { name: 'Brush' })).toHaveProperty('ariaChecked', 'true');
    expect(screen.getByRole('radio', { name: 'Layer' })).toHaveProperty('ariaChecked', 'false');
    rerender(<ModeIndicator mode="layer" onChange={vi.fn()} />); // Tab changed the store
    expect(screen.getByRole('radio', { name: 'Layer' })).toHaveProperty('ariaChecked', 'true');
  });

  it('R6 clicking the other mode asks for it, clicking the current one asks for nothing', () => {
    const onChange = vi.fn();
    render(<ModeIndicator mode="brush" onChange={onChange} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Brush' }));
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('radio', { name: 'Layer' }));
    expect(onChange).toHaveBeenCalledWith('layer');
  });
});

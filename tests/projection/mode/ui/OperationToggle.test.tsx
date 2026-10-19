// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OperationToggle } from '../../../../src/projection/mode/ui/OperationToggle';

afterEach(cleanup);

const names = (): string[] => screen.getAllByRole('radio').map((radio) => radio.textContent ?? '');

describe('OperationToggle', () => {
  it('R7 Brush mode offers Add, Remove, Equalize and Restore, with the current one selected', () => {
    render(<OperationToggle mode="brush" operation="equalize" onSelect={vi.fn()} />);
    expect(names()).toEqual(['Add', 'Remove', 'Equalize', 'Restore']);
    expect(screen.getByRole('radio', { name: 'Equalize' })).toHaveProperty('ariaChecked', 'true');
  });

  it('R7 Layer mode offers Add/Remove and Equalize only; Add/Remove stands for the stored add', () => {
    const onSelect = vi.fn();
    render(<OperationToggle mode="layer" operation="add" onSelect={onSelect} />);
    expect(names()).toEqual(['Add/Remove', 'Equalize']);
    expect(screen.getByRole('radio', { name: 'Add/Remove' })).toHaveProperty('ariaChecked', 'true');
    fireEvent.click(screen.getByRole('radio', { name: 'Equalize' }));
    expect(onSelect).toHaveBeenCalledWith('equalize');
  });

  it('R9 choosing a segment reports that operation at once', () => {
    const onSelect = vi.fn();
    render(<OperationToggle mode="brush" operation="add" onSelect={onSelect} />);
    fireEvent.click(screen.getByRole('radio', { name: 'Restore' }));
    expect(onSelect).toHaveBeenCalledWith('restore');
  });

  it('R28 a disabled toggle takes no clicks', () => {
    const onSelect = vi.fn();
    render(<OperationToggle mode="brush" operation="add" onSelect={onSelect} disabled />);
    fireEvent.click(screen.getByRole('radio', { name: 'Remove' }));
    expect(onSelect).not.toHaveBeenCalled();
  });
});

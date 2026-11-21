// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { describeTooltipOf } from '../../../support/tooltipDescription';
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

describe('OperationToggle in a mask set (mask-mode R5, R7)', () => {
  it('mask-mode R7 Remove and Equalize are drawn disabled with the tooltip "Not used for masks."; Add and Restore stay', () => {
    render(<OperationToggle mode="brush" operation="add" kind="mask" onSelect={vi.fn()} />);
    expect(names()).toEqual(['Add', 'Remove', 'Equalize', 'Restore']);
    for (const name of ['Remove', 'Equalize']) {
      const radio = screen.getByRole('radio', { name });
      expect((radio as HTMLButtonElement).disabled).toBe(true);
      expect(describeTooltipOf(radio)).toContain('Not used for masks.');
    }
    for (const name of ['Add', 'Restore']) expect((screen.getByRole('radio', { name }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('mask-mode R7 keyboard arrows skip the disabled choices', () => {
    const onSelect = vi.fn();
    render(<OperationToggle mode="brush" operation="add" kind="mask" onSelect={onSelect} />);
    fireEvent.keyDown(screen.getByRole('radiogroup'), { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('restore');
  });

  it('mask-mode R6 Layer mode of a mask set shows Add/Remove and a disabled Equalize with the tooltip', () => {
    render(<OperationToggle mode="layer" operation="add" kind="mask" onSelect={vi.fn()} />);
    expect(names()).toEqual(['Add/Remove', 'Equalize']);
    const equalize = screen.getByRole('radio', { name: 'Equalize' });
    expect((equalize as HTMLButtonElement).disabled).toBe(true);
    expect(describeTooltipOf(equalize)).toContain('Not used for masks.');
  });

  it('mask-mode R1 an albedo set leaves every choice enabled', () => {
    render(<OperationToggle mode="brush" operation="add" kind="albedo" onSelect={vi.fn()} />);
    for (const radio of screen.getAllByRole('radio')) expect((radio as HTMLButtonElement).disabled).toBe(false);
  });
});

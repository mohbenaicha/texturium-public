// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShadingModeControl } from '../../src/app/ShadingModeControl';
import { openTooltipTextOf } from '../support/tooltipDescription';

afterEach(cleanup);

describe('ShadingModeControl', () => {
  it('viewport-layout R6 it reads Shaded | A | N | R | M, each map with its full name as accessible name and tooltip', () => {
    render(<ShadingModeControl value="lit" onChange={() => undefined} />);
    const radios = within(screen.getByRole('radiogroup', { name: 'Shading mode' })).getAllByRole('radio');
    expect(radios.map((radio) => radio.textContent)).toEqual(['Shaded', 'A', 'N', 'R', 'M']);
    expect(radios.slice(1).map((radio) => radio.getAttribute('title'))).toEqual([null, null, null, null]);
    expect(radios.slice(1).map((radio) => openTooltipTextOf(radio))).toEqual([
      'Albedo. Shows only the base colour, with no lighting.',
      'Normal. Shows the normal map as colours.',
      'Rough. Shows roughness as grey: white is matte, black is shiny.',
      'Metal. Shows metalness as grey: white is metal, black is not.',
    ]);
    for (const name of ['Shaded', 'Albedo', 'Normal', 'Rough', 'Metal']) expect(screen.getByRole('radio', { name })).toBeTruthy();
  });

  it('viewport-layout R6 only the four maps carry the hover eye, Shaded does not', () => {
    render(<ShadingModeControl value="lit" onChange={() => undefined} />);
    expect(screen.getByRole('radio', { name: 'Shaded' }).querySelector('svg')).toBeNull();
    for (const name of ['Albedo', 'Normal', 'Rough', 'Metal']) expect(screen.getByRole('radio', { name }).querySelector('svg')).not.toBeNull();
  });

  it('viewport-layout R6 the current mode is checked and choosing another reports it', async () => {
    const onChange = vi.fn();
    render(<ShadingModeControl value="albedo" onChange={onChange} />);
    expect(screen.getByRole('radio', { name: 'Albedo' }).getAttribute('aria-checked')).toBe('true');
    await userEvent.click(screen.getByRole('radio', { name: 'Metal' }));
    expect(onChange).toHaveBeenCalledWith('metal');
  });
});

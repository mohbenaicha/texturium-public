// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecompositionCard } from '@mat/app/panels/setup/DecompositionCard';
import { makeGenerationPanel } from '../generate/fakeGeneration';

afterEach(cleanup);

const card = { settings: { provider: 'openai', modelId: 'some-model', resolutionKey: '1K', quality: null }, problem: null };

describe('DecompositionCard', () => {
  it('materialgen generation R77 an included card has the settings line, not the selects', () => {
    render(<DecompositionCard generation={makeGenerationPanel()} card={card as never} canInclude onIncludedChange={vi.fn()} onSettings={vi.fn()} />);
    expect(screen.getByRole('button', { name: 'Metal-Roughness settings' }).textContent).toBe('some-model | 1K');
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('materialgen generation R77 a card that is not included has no settings line', () => {
    render(<DecompositionCard generation={makeGenerationPanel()} card={undefined} canInclude onIncludedChange={vi.fn()} onSettings={vi.fn()} />);
    expect(screen.queryByRole('button', { name: 'Metal-Roughness settings' })).toBeNull();
  });
});

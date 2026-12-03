// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { LayoutPreview } from '@mat/app/panels/setup/LayoutPreview';

afterEach(cleanup);

describe('LayoutPreview', () => {
  it('materialgen generation R77 with no layout the maps stay in the host frame', () => {
    render(<LayoutPreview choice={null} tileNames={['Albedo', 'Height']} frame={(index, picture) => <span data-testid={`framed-${index}`}>{picture}</span>} />);
    expect(screen.getByTestId('framed-0').textContent).toBe('Albedo');
    expect(screen.getByTestId('framed-1').textContent).toBe('Height');
  });

  it('materialgen generation R77 with no layout and no frame there is nothing to draw', () => {
    const { container } = render(<LayoutPreview choice={null} tileNames={['']} />);
    expect(container.firstChild).toBeNull();
  });
});

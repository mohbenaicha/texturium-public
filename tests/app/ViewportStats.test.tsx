// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { ViewportStats } from '../../src/app/ViewportStats';

afterEach(cleanup);

describe('ViewportStats', () => {
  it('viewport-layout R10 shows the triangle and vertex counts on two lines', () => {
    render(<ViewportStats triangleCount={23283} vertexCount={14758} />);
    const stats = screen.getByTestId('viewport-stats');
    const lines = Array.from(stats.children).map((line) => line.textContent);
    expect(lines).toEqual(['Triangles 23,283', 'Vertices 14,758']);
  });

  it('viewport-layout R10 shows nothing without a model', () => {
    render(<ViewportStats triangleCount={null} vertexCount={null} />);
    expect(screen.queryByTestId('viewport-stats')).toBeNull();
  });

  it('viewport-layout R10 has no UV status and no debug label', () => {
    render(<ViewportStats triangleCount={1} vertexCount={1} />);
    expect(screen.queryByText(/UV/)).toBeNull();
    expect(screen.queryByText(/Debug/)).toBeNull();
  });
});

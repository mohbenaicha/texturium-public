// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { shellStore } from '../../src/app/shellStore';
import { UvTabFromShell } from '../../src/app/uv/UvTabFromShell';
import { quadLayout } from './uvLayoutFixtures';

beforeEach(() => {
  shellStore.setState({ uvZoom: 100, uvOverlay: 'none' });
  HTMLCanvasElement.prototype.getContext = (() => null) as never;
});
afterEach(cleanup);

const tab = () => render(<UvTabFromShell state={{ status: 'ready', layout: quadLayout() }} coverageAvailable={false} />);

describe('UvTabFromShell', () => {
  it('R7 the Zoom slider shows the zoom kept in the shell store', () => {
    shellStore.setState({ uvZoom: 250 });
    tab();
    expect(screen.getByText('250%')).toBeTruthy();
  });

  it('R7 a zoom reported by the tab is kept in the shell store, and a change of the store reaches the tab', () => {
    tab();
    fireEvent.change(screen.getByRole('slider', { name: 'Zoom' }), { target: { value: '300' } });
    expect(shellStore.getState().uvZoom).toBe(300);
    act(() => shellStore.getState().setUvZoom(400));
    expect(screen.getByText('400%')).toBeTruthy();
  });
});

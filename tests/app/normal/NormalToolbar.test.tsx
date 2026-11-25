// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NormalPanel } from '../../../src/app/normal/NormalPanel';
import { NormalToolbar } from '../../../src/app/normal/NormalToolbar';
import { initialReauthorState, type ReauthorState } from '../../../src/app/normal/reauthorTypes';
import type { PixelPicture } from '../../../src/generation/normal/uprightTypes';

afterEach(cleanup);

const open = (over: Partial<ReauthorState> = {}): ReauthorState => ({ ...initialReauthorState(), phase: 'open', ...over });
const fakeSession = () => ({ release: vi.fn(), reset: vi.fn(), close: vi.fn(() => Promise.resolve()) });
const renderToolbar = (state: ReauthorState, session = fakeSession(), message: string | null = null) => render(<NormalToolbar state={state} message={message} session={session} />);
const P = (slopeDeg: number) => ({ slopeDeg, seamRadius: 4, seamFlatten: 100 });

describe('NormalToolbar (normal-reauthor R3, R4, R11)', () => {
  it('normal-reauthor R3 it is a toolbar named like the projection tools, with the sliders in compact rows', () => {
    renderToolbar(open());
    const toolbar = screen.getByRole('toolbar', { name: 'Normal map tools' });
    expect(toolbar.classList.contains('normal-toolbar')).toBe(true);
    expect(toolbar.querySelectorAll('.ui-slider[data-layout="row"]')).toHaveLength(3);
  });

  it('normal-reauthor R4 shows the three sliders with their ranges, steps and defaults', () => {
    renderToolbar(open());
    const slope = screen.getByRole('slider', { name: 'Slope strength' }) as HTMLInputElement;
    const blend = screen.getByRole('slider', { name: 'Seam blend' }) as HTMLInputElement;
    const flatten = screen.getByRole('slider', { name: 'Seam flatten' }) as HTMLInputElement;
    expect([slope.min, slope.max, slope.step, slope.value]).toEqual(['5', '80', '1', '45']);
    expect([blend.min, blend.max, blend.step, blend.value]).toEqual(['0', '16', '0.5', '4']);
    expect([flatten.min, flatten.max, flatten.step, flatten.value]).toEqual(['0', '100', '1', '100']);
  });

  it('normal-reauthor R11 a slider sends its value to the session only when it is let go, and only the one that moved', () => {
    const session = fakeSession();
    renderToolbar(open(), session);
    const slope = screen.getByRole('slider', { name: 'Slope strength' });
    fireEvent.change(slope, { target: { value: '60' } });
    expect(session.release).not.toHaveBeenCalled();
    fireEvent.keyUp(slope);
    expect(session.release).toHaveBeenCalledTimes(1);
    expect(session.release).toHaveBeenCalledWith({ slopeDeg: 60 });
  });

  it('normal-reauthor R3 Close and Escape close the panel', () => {
    const session = fakeSession();
    renderToolbar(open(), session);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(session.close).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(session.close).toHaveBeenCalledTimes(2);
  });

  it('normal-reauthor R4 Reset is off while the sliders hold the saved values and sends reset otherwise', () => {
    const session = fakeSession();
    const { rerender } = renderToolbar(open(), session);
    expect((screen.getByRole('button', { name: 'Reset' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<NormalToolbar state={open({ draft: P(60), applied: P(60) })} message={null} session={session} />);
    fireEvent.click(screen.getByRole('button', { name: 'Reset' }));
    expect(session.reset).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R3 the sliders are off while the picture is loading', () => {
    renderToolbar(open({ phase: 'loading' }));
    expect((screen.getByRole('slider', { name: 'Slope strength' }) as HTMLInputElement).disabled).toBe(true);
  });

  it('normal-reauthor R14 the sliders and Reset are off while the panel is closing or flushing (T26)', () => {
    renderToolbar(open({ closing: 'close', draft: P(60) }));
    expect((screen.getByRole('slider', { name: 'Slope strength' }) as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Reset' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('normal-reauthor R15 a failure message is an alert in the toolbar', () => {
    renderToolbar(open(), fakeSession(), 'The normal map could not be updated.');
    expect(screen.getByRole('alert').textContent).toBe('The normal map could not be updated.');
  });
});

describe('NormalToolbar with the panel\'s enlarged preview (normal-reauthor R3)', () => {
  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => 'blob:fake/1');
    URL.revokeObjectURL = vi.fn();
  });

  it('normal-reauthor R3 with the enlarged preview open Escape closes the viewer only; the next Escape closes the panel', async () => {
    const session = fakeSession();
    const shown: PixelPicture = { side: 2, rgba: new Uint8ClampedArray(16) };
    render(
      <>
        <NormalToolbar state={open()} message={null} session={session} />
        <NormalPanel state={open()} preview={shown} encodePng={() => Promise.resolve(new Blob([new Uint8Array([1])]))} />
      </>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Enlarge normal map preview' }));
    await screen.findByTestId('image-viewer-frame');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(session.close).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByTestId('image-viewer-frame')).toBeNull());
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(session.close).toHaveBeenCalledTimes(1);
  });
});

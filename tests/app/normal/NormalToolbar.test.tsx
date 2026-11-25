// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NormalPanel } from '../../../src/app/normal/NormalPanel';
import { NormalToolbar } from '../../../src/app/normal/NormalToolbar';
import { initialReauthorState, type ReauthorState } from '../../../src/app/normal/reauthorTypes';
import type { PixelPicture } from '../../../src/generation/normal/uprightTypes';
import { openTooltipTextOf } from '../../support/tooltipDescription';

afterEach(cleanup);

const open = (over: Partial<ReauthorState> = {}): ReauthorState => ({ ...initialReauthorState(), phase: 'open', ...over });
const fakeSession = () => ({ release: vi.fn(), reset: vi.fn(), close: vi.fn(() => Promise.resolve()) });
const renderToolbar = (state: ReauthorState, session = fakeSession(), message: string | null = null, sharpenable = true) => render(<NormalToolbar state={state} message={message} session={session} sharpenable={sharpenable} />);
const P = (slopeDeg: number) => ({ slopeDeg, seamRadius: 4, seamFlatten: 100, sharpness: 0 });

describe('NormalToolbar (normal-reauthor R3, R4, R11)', () => {
  it('normal-reauthor R3 it is a toolbar named like the projection tools, with the sliders in compact rows', () => {
    renderToolbar(open());
    const toolbar = screen.getByRole('toolbar', { name: 'Normal map tools' });
    expect(toolbar.classList.contains('normal-toolbar')).toBe(true);
    expect(toolbar.querySelectorAll('.ui-slider[data-layout="row"]')).toHaveLength(4);
  });

  it('normal-height-edit R9 Sharpness is a fourth slider from 0 to 2 in steps of 0.05, at 0 by default, and sends only itself when let go', () => {
    const session = fakeSession();
    renderToolbar(open(), session);
    const sharpness = screen.getByRole('slider', { name: 'Sharpness' }) as HTMLInputElement;
    expect([sharpness.min, sharpness.max, sharpness.step, sharpness.value]).toEqual(['0', '2', '0.05', '0']);
    fireEvent.change(sharpness, { target: { value: '1.25' } });
    fireEvent.keyUp(sharpness, { key: 'ArrowRight' });
    expect(session.release).toHaveBeenCalledWith({ sharpness: 1.25 });
  });

  it('normal-height-edit R13 for a normal map without a height Sharpness is off and reads 0 with its reason as the tooltip', () => {
    renderToolbar(open({ draft: { ...P(45), sharpness: 1.5 } }), fakeSession(), null, false);
    const sharpness = screen.getByRole('slider', { name: 'Sharpness' }) as HTMLInputElement;
    expect(sharpness.disabled).toBe(true);
    expect(sharpness.value).toBe('0');
    expect(openTooltipTextOf(screen.getByText('Sharpness'))).toBe('Sharpness. This normal map was made before heights were kept.');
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
    rerender(<NormalToolbar state={open({ draft: P(60), applied: P(60) })} message={null} session={session} sharpenable />);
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
        <NormalToolbar state={open()} message={null} session={session} sharpenable />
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

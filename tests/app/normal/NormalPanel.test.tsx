// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NormalPanel } from '../../../src/app/normal/NormalPanel';
import { initialReauthorState, type ReauthorState } from '../../../src/app/normal/reauthorTypes';
import type { PixelPicture } from '../../../src/generation/normal/uprightTypes';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const open = (over: Partial<ReauthorState> = {}): ReauthorState => ({ ...initialReauthorState(), phase: 'open', ...over });
const picture = (side = 2): PixelPicture => ({ side, rgba: new Uint8ClampedArray(side * side * 4) });
const encodePng = vi.fn<(picture: PixelPicture) => Promise<Blob>>(() => Promise.resolve(new Blob([new Uint8Array([1])], { type: 'image/png' })));
const renderPanel = (state: ReauthorState, preview: PixelPicture | null = null) => render(<NormalPanel state={state} preview={preview} encodePng={encodePng} />);
const P = (slopeDeg: number) => ({ slopeDeg, seamRadius: 4, seamFlatten: 100, sharpness: 0 });

interface FakeContext {
  drawImage: ReturnType<typeof vi.fn>;
  clearRect: ReturnType<typeof vi.fn>;
  putImageData: ReturnType<typeof vi.fn>;
}

/** jsdom has no canvas: every canvas gets this fake context, and the test reads what was drawn. */
function fakeCanvasContexts(): FakeContext[] {
  const contexts: FakeContext[] = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => {
    const context: FakeContext = { drawImage: vi.fn(), clearRect: vi.fn(), putImageData: vi.fn() };
    contexts.push(context);
    return context;
  }) as never);
  vi.stubGlobal('ImageData', class { constructor(public data: Uint8ClampedArray, public width: number, public height: number) {} });
  return contexts;
}

/** The panel's own status: the toolbar's sliders have live regions of their own. */
const panelStatus = (): HTMLElement => document.querySelector<HTMLElement>('.normal-panel__preview [role="status"]')!;

describe('NormalPanel: preview and status overlay (normal-reauthor R3)', () => {
  it('normal-reauthor R3 the tab\'s panel holds the preview and the status, and no slider', () => {
    renderPanel(open());
    expect(screen.getByRole('region', { name: 'Normal map' })).toBeTruthy();
    expect(screen.getByLabelText('Normal map preview')).toBeTruthy();
    expect(screen.queryAllByRole('slider')).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
  });

  it('normal-reauthor R3 the status is in the preview frame, so it takes no height of its own', () => {
    renderPanel(open({ running: 1, runningParams: P(60) }));
    expect(panelStatus().textContent).toBe('Updating…');
    expect(document.querySelectorAll('.normal-panel > [role="status"]')).toHaveLength(0);
  });

  it('normal-reauthor R3 the status region is always present (empty when idle) so showing a word never adds an element', () => {
    renderPanel(open());
    expect(panelStatus().textContent).toBe('');
  });

  it('normal-reauthor R3 the status words: Loading while loading, Updating while a job runs or waits, Saving while a write runs', () => {
    const { rerender } = renderPanel(open({ phase: 'loading' }));
    expect(panelStatus().textContent).toBe('Loading…');
    rerender(<NormalPanel state={open({ waiting: P(60) })} preview={null} encodePng={encodePng} />);
    expect(panelStatus().textContent).toBe('Updating…');
    rerender(<NormalPanel state={open({ save: 'writing' })} preview={null} encodePng={encodePng} />);
    expect(panelStatus().textContent).toBe('Saving…');
  });

  it('normal-reauthor R3 the preview draws the pixels it is given, scaled into its canvas', () => {
    const contexts = fakeCanvasContexts();
    renderPanel(open(), picture(2));
    const canvas = screen.getByLabelText('Normal map preview') as HTMLCanvasElement;
    expect(canvas.tagName).toBe('CANVAS');
    const scaled = contexts.find((context) => context.drawImage.mock.calls.length > 0)!;
    expect(scaled.drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, canvas.width, canvas.height);
  });

  it('normal-reauthor R3 an empty preview (loading) draws nothing but clears the frame', () => {
    const contexts = fakeCanvasContexts();
    renderPanel(open({ phase: 'loading' }));
    expect(contexts.every((context) => context.drawImage.mock.calls.length === 0)).toBe(true);
    expect(contexts.some((context) => context.clearRect.mock.calls.length > 0)).toBe(true);
  });

  it('normal-reauthor R3 new pixels redraw the preview', () => {
    const contexts = fakeCanvasContexts();
    const { rerender } = renderPanel(open(), picture(2));
    const before = contexts.reduce((sum, context) => sum + context.drawImage.mock.calls.length, 0);
    rerender(<NormalPanel state={open()} preview={picture(4)} encodePng={encodePng} />);
    const after = contexts.reduce((sum, context) => sum + context.drawImage.mock.calls.length, 0);
    expect(after).toBeGreaterThan(before);
  });
});

describe('NormalPanel: click the preview to enlarge it (normal-reauthor R3)', () => {
  const enlargeButton = (): HTMLButtonElement => screen.getByRole('button', { name: 'Enlarge normal map preview' }) as HTMLButtonElement;

  beforeEach(() => {
    encodePng.mockClear();
    let count = 0;
    URL.createObjectURL = vi.fn(() => `blob:fake/${++count}`);
    URL.revokeObjectURL = vi.fn();
  });

  it('normal-reauthor R3 an empty preview cannot be clicked', () => {
    renderPanel(open({ phase: 'loading' }));
    expect(enlargeButton().disabled).toBe(true);
  });

  it('normal-reauthor R3 clicking the preview opens the large viewer with the picture as a PNG', async () => {
    const shown = picture(2);
    renderPanel(open(), shown);
    fireEvent.click(enlargeButton());
    const frame = await screen.findByTestId('image-viewer-frame');
    expect(encodePng).toHaveBeenCalledWith(shown);
    await waitFor(() => expect(frame.querySelector('img')?.getAttribute('src')).toBe('blob:fake/1'));
  });

  it('normal-reauthor R3 the viewer shows a still copy: a later job does not re-encode or change it', async () => {
    const { rerender } = renderPanel(open(), picture(2));
    fireEvent.click(enlargeButton());
    await screen.findByTestId('image-viewer-frame');
    rerender(<NormalPanel state={open()} preview={picture(4)} encodePng={encodePng} />);
    expect(encodePng).toHaveBeenCalledTimes(1);
  });

  it('normal-reauthor R3 a picture that cannot be encoded shows that the preview is unavailable', async () => {
    encodePng.mockImplementationOnce(() => Promise.reject(new Error('no canvas')));
    renderPanel(open(), picture(2));
    fireEvent.click(enlargeButton());
    expect((await screen.findAllByText('Preview unavailable')).length).toBe(1);
  });
});

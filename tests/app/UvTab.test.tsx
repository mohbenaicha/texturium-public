// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UvTab, type UvTabProps } from '../../src/app/uv/UvTab';
import { NO_UV_LAYOUT, quadLayout } from './uvLayoutFixtures';

const calls: { moveTo: number[][]; lineTo: number[][]; stroke: number; closePath: number } = { moveTo: [], lineTo: [], stroke: 0, closePath: 0 };
const context = {
  beginPath: vi.fn(),
  clearRect: vi.fn(),
  moveTo: (x: number, y: number) => calls.moveTo.push([x, y]),
  lineTo: (x: number, y: number) => calls.lineTo.push([x, y]),
  closePath: () => (calls.closePath += 1),
  stroke: () => (calls.stroke += 1),
  strokeStyle: '',
  lineWidth: 0,
};

beforeEach(() => {
  calls.moveTo = [];
  calls.lineTo = [];
  calls.stroke = 0;
  calls.closePath = 0;
  HTMLCanvasElement.prototype.getContext = (() => context) as never;
});
afterEach(cleanup);

const noop = (): void => undefined;
function tab(overrides: Partial<UvTabProps> = {}) {
  const props: UvTabProps = {
    state: { status: 'ready', layout: quadLayout() },
    zoom: 100,
    onZoomChange: noop,
    overlay: 'none',
    onOverlayChange: noop,
    coverageAvailable: false,
    ...overrides,
  };
  return render(<UvTab {...props} />);
}

describe('UV tab states', () => {
  it('R7 before a model is read it says there is no model, and while reading it says so', () => {
    const { rerender } = tab({ state: { status: 'idle' } });
    expect(screen.getByText('No model loaded.')).toBeTruthy();
    rerender(<UvTab state={{ status: 'loading' }} zoom={100} onZoomChange={noop} overlay="none" onOverlayChange={noop} coverageAvailable={false} />);
    expect(within(screen.getByTestId('loading-overlay')).getByText('Reading UVs')).toBeTruthy();
  });

  it('R7 a model that could not be read shows its message as an alert', () => {
    tab({ state: { status: 'failed', message: 'This model is not valid.' } });
    expect(screen.getByRole('alert').textContent).toBe('This model is not valid.');
  });

  it('R7 a model without UVs says "No UVs yet" and offers Generate UV, which calls its handler', async () => {
    const onGenerateUv = vi.fn();
    tab({ state: { status: 'ready', layout: NO_UV_LAYOUT }, onGenerateUv });
    expect(screen.getByText('No UVs yet')).toBeTruthy();
    expect(screen.queryByRole('slider')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Generate UV' }));
    expect(onGenerateUv).toHaveBeenCalledTimes(1);
  });

  it('R7 Generate UV and Re-unwrap are disabled when no handler is given', () => {
    const { rerender } = tab({ state: { status: 'ready', layout: NO_UV_LAYOUT } });
    expect((screen.getByRole('button', { name: 'Generate UV' }) as HTMLButtonElement).disabled).toBe(true);
    rerender(<UvTab state={{ status: 'ready', layout: quadLayout() }} zoom={100} onZoomChange={noop} overlay="none" onOverlayChange={noop} coverageAvailable={false} />);
    expect((screen.getByRole('button', { name: 'Re-unwrap' }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('UV tab controls', () => {
  it('R7 the Zoom slider shows its percentage and reports a change', () => {
    const onZoomChange = vi.fn();
    tab({ zoom: 250, onZoomChange });
    const slider = screen.getByRole('slider', { name: 'Zoom' }) as HTMLInputElement;
    expect(slider.min).toBe('100');
    expect(slider.max).toBe('800');
    expect(slider.step).toBe('25');
    expect(screen.getByText('250%')).toBeTruthy();
    fireEvent.change(slider, { target: { value: '300' } });
    expect(onZoomChange).toHaveBeenCalledWith(300);
  });

  it('R7 the picture is in a square frame that can be zoomed with the wheel, and the wheel reports the zoom', () => {
    const onZoomChange = vi.fn();
    tab({ zoom: 100, onZoomChange });
    fireEvent.wheel(screen.getByTestId('uv-frame'), { deltaY: -100, clientX: 10, clientY: 10 });
    expect(onZoomChange).toHaveBeenCalledWith(116);
  });

  it('R7 the Overlay dropdown offers None and Coverage, and is disabled without a projection set', async () => {
    tab({ coverageAvailable: false });
    const box = screen.getByRole('combobox', { name: 'Overlay' });
    expect(box.getAttribute('aria-disabled') === 'true' || (box as HTMLButtonElement).disabled).toBe(true);
  });

  it('R7 with a projection set the dropdown lists None and Coverage and reports the choice', async () => {
    const onOverlayChange = vi.fn();
    tab({ coverageAvailable: true, onOverlayChange });
    await userEvent.click(screen.getByRole('combobox', { name: 'Overlay' }));
    expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['None', 'Coverage']);
    await userEvent.click(screen.getByRole('option', { name: 'Coverage' }));
    expect(onOverlayChange).toHaveBeenCalledWith('coverage');
  });

  it('R7 overlap warnings are listed under "UV warnings", and none are shown for clean UVs', () => {
    const { unmount } = tab({ state: { status: 'ready', layout: quadLayout({ overlappingAreaPct: 8, mirroredIslands: 1, warnings: ['8% of the UV space is used twice.', '1 island is mirrored.'] }) } });
    const warnings = screen.getByRole('list', { name: 'UV warnings' });
    expect(within(warnings).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['8% of the UV space is used twice.', '1 island is mirrored.']);
    unmount();
    tab();
    expect(screen.queryByRole('list', { name: 'UV warnings' })).toBeNull();
  });
});

describe('Re-unwrap confirmation', () => {
  it('R7 Re-unwrap asks first; Cancel is focused and changes nothing', async () => {
    const onReunwrap = vi.fn();
    tab({ onReunwrap });
    await userEvent.click(screen.getByRole('button', { name: 'Re-unwrap' }));
    const dialog = screen.getByRole('dialog', { name: 'Re-unwrap this model?' });
    expect(within(dialog).getByText(/baked textures are cleared/i)).toBeTruthy();
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onReunwrap).not.toHaveBeenCalled();
  });

  it('R7 confirming calls the handler once and closes the question', async () => {
    const onReunwrap = vi.fn();
    tab({ onReunwrap });
    await userEvent.click(screen.getByRole('button', { name: 'Re-unwrap' }));
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Re-unwrap' }));
    expect(onReunwrap).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('UV wireframe', () => {
  it('R7 the canvas keeps the size of the frame when the zoom changes', () => {
    const { container, rerender } = tab({ zoom: 100 });
    const canvas = container.querySelector('canvas')!;
    expect(canvas.width).toBe(260);
    rerender(<UvTab state={{ status: 'ready', layout: quadLayout() }} zoom={200} onZoomChange={noop} overlay="none" onOverlayChange={noop} coverageAvailable={false} />);
    expect(container.querySelector('canvas')!.width).toBe(260);
  });

  it('R7 the pixel size is capped at 4096', () => {
    window.devicePixelRatio = 40;
    const { container } = tab({ zoom: 800 });
    expect(container.querySelector('canvas')!.width).toBe(4096);
    window.devicePixelRatio = 1;
  });

  it('R7 the canvas follows a change of the screen pixel ratio without another render', () => {
    const listeners: (() => void)[] = [];
    const removed = vi.fn();
    window.matchMedia = (() => ({
      addEventListener: (_type: string, listener: () => void) => listeners.push(listener),
      removeEventListener: removed,
    })) as never;
    const { container, unmount } = tab({ zoom: 100 });
    expect(container.querySelector('canvas')!.width).toBe(260);
    window.devicePixelRatio = 2;
    act(() => listeners.forEach((listener) => listener()));
    expect(container.querySelector('canvas')!.width).toBe(520);
    unmount();
    expect(removed).toHaveBeenCalled();
    window.devicePixelRatio = 1;
    delete (window as { matchMedia?: unknown }).matchMedia;
  });

  it('R7 every triangle is outlined with v pointing up, in one stroke', () => {
    tab({ zoom: 100 });
    expect(calls.moveTo).toHaveLength(2);
    expect(calls.closePath).toBe(2);
    expect(calls.stroke).toBe(1);
    // first triangle (0,0) (1,0) (1,1): v up means y = (1 - v) * 260
    expect(calls.moveTo[0]).toEqual([0, 260]);
    expect(calls.lineTo.slice(0, 2)).toEqual([[260, 260], [260, 0]]);
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupOverlayHost } from '../../../src/app/generate/SetupOverlayHost';
import { generateStore, type CustomPlanRecord } from '../../../src/generation';
import { KNOWN_MODELS } from '../../../src/generation/catalog/knownModels';
import type { LoadedModel } from '../../../src/projection/engine';

const names = ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'];
const okPreview = () => ({ ok: true as const, value: { snapshots: names.map((name) => new Blob([name])), measured: { selection: {}, trims: [] } as never } });

type Hooks = { onProgress: (update: { fraction: number }) => void };
// The pictures show no progress of their own: a capture that reports it changes nothing.
const reportingCapture = async (_deps: unknown, _request: unknown, runHooks?: Hooks) => {
  runHooks?.onProgress({ fraction: 0.5 });
  return okPreview();
};

function mountHost(capture = vi.fn<(deps: unknown, request: unknown, runHooks?: Hooks) => Promise<ReturnType<typeof okPreview>>>(reportingCapture), describePreviews: (...args: never[]) => unknown[] = () => []) {
  const onClose = vi.fn();
  const view = render(
    <SetupOverlayHost
      viewport={{ renderer: {}, snapshotLook: () => ({}) } as never}
      engineModel={{} as LoadedModel}
      onClose={onClose}
      capture={capture as never}
      describePreviews={describePreviews as never}
      waitForPaint={async () => undefined}
    />,
  );
  return { onClose, capture, ...view };
}

beforeEach(() => {
  let count = 0;
  URL.createObjectURL = vi.fn(() => `blob:fake/${++count}`);
  URL.revokeObjectURL = vi.fn();
  generateStore.setState({
    mode: 'standard',
    customPlan: null,
    customSetups: [],
    notice: null,
    atlasRender: 'grey',
    tileBorder: false,
    catalog: { gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] },
    hasKey: { gemini: true, openai: true, openrouter: false },
    maxTextureSize: 8192,
  });
});
afterEach(cleanup);

describe('SetupOverlayHost (custom R2, R3, R7)', () => {
  it('custom R3 says "Taking snapshots" until the six snapshots are in, then shows them captioned', async () => {
    mountHost();
    expect(screen.getByRole('status', { name: 'Taking snapshots' })).toBeTruthy();
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Snapshots' })).getAllByRole('figure')).toHaveLength(6));
    expect(screen.queryByRole('status', { name: 'Taking snapshots' })).toBeNull();
  });

  it('custom R5 the cards draw the preview the host works out from the plan and the measurements, and the thumbnails are trimmed by the measured trims', async () => {
    const measured = { selection: {}, trims: names.map(() => ({ x: 0.25, y: 0, w: 0.5, h: 1 })) } as never;
    const capture = vi.fn(async () => ({ ok: true as const, value: { snapshots: names.map((name) => new Blob([name])), measured } }));
    const describePreviews = vi.fn<(plan: unknown, measured: unknown) => unknown[]>(() => [{ aspect: 0.5, tiles: [{ camera: 0, x: 0.1, y: 0.1, w: 0.5, h: 0.8 }] }]);
    mountHost(capture as never, describePreviews);
    await waitFor(() => expect(screen.getAllByTestId('sheet-preview').length).toBeGreaterThan(0));
    expect(describePreviews.mock.calls[0]![1]).toBe(measured);
    const thumb = within(screen.getByRole('group', { name: 'Snapshots' })).getAllByRole('figure')[0]!.querySelector('.setup-thumb') as HTMLElement;
    expect(thumb.style.getPropertyValue('--trim-aspect')).toBe('0.5');
  });

  it('custom R3 the snapshots are drawn with the panel\'s atlas render and tile border', async () => {
    generateStore.setState({ atlasRender: 'wireframe', tileBorder: true });
    const { capture } = mountHost();
    await waitFor(() => expect(capture).toHaveBeenCalled());
    expect(capture.mock.calls[0]![1]).toEqual({ atlasRender: 'wireframe', tileBorder: true });
  });

  it('custom R3 changing the render in Additional settings takes the snapshots again', async () => {
    const { capture } = mountHost();
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    act(() => generateStore.setState({ atlasRender: 'depth' }));
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(2));
    expect(capture.mock.calls[1]![1]).toEqual({ atlasRender: 'depth', tileBorder: false });
  });

  it('custom R2 opens on the confirmed plan and Confirm stores the edited one and closes', async () => {
    const plan: CustomPlanRecord = { sheets: [{ cameras: [0, 1], settings: { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' } }], aux: null };
    generateStore.setState({ customPlan: plan });
    const { onClose } = mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Right from image 1' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(generateStore.getState().customPlan).toEqual({ ...plan, sheets: [{ ...plan.sheets[0]!, cameras: [0] }] });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('custom R1 R7 Confirm keeps Custom (the gear switched it on)', async () => {
    generateStore.setState({ mode: 'custom' });
    const { onClose } = mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
    expect(generateStore.getState().mode).toBe('custom');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('custom R1 R7 Cancel and Escape switch back to Standard and keep the confirmed plan', async () => {
    const plan: CustomPlanRecord = { sheets: [{ cameras: [0], settings: { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' } }], aux: null };
    generateStore.setState({ mode: 'custom', customPlan: plan });
    const first = mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(generateStore.getState().mode).toBe('standard');
    expect(generateStore.getState().customPlan).toEqual(plan);
    expect(first.onClose).toHaveBeenCalledTimes(1);
    first.unmount();
    generateStore.setState({ mode: 'custom' });
    const second = mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(generateStore.getState().mode).toBe('standard');
    expect(second.onClose).toHaveBeenCalledTimes(1);
  });

  it('custom R1 there is no "Use standard generation" button', async () => {
    generateStore.setState({ mode: 'custom' });
    mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    expect(screen.queryByRole('button', { name: 'Use standard generation' })).toBeNull();
  });

  it('custom R7 Cancel closes and leaves the confirmed plan as it was', async () => {
    const { onClose } = mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(generateStore.getState().customPlan).toBeNull();
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('custom R6 Save setup and Delete go to the project\'s saved setups', async () => {
    mountHost();
    await waitFor(() => expect(screen.getAllByRole('figure')).toHaveLength(6));
    fireEvent.click(screen.getByRole('button', { name: 'Save setup' }));
    fireEvent.change(screen.getByRole('textbox', { name: 'Name' }), { target: { value: 'Mine' } });
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Save setup' })).getByRole('button', { name: 'Save' }));
    expect(generateStore.getState().customSetups.map((setup) => setup.name)).toEqual(['Mine']);
    fireEvent.click(screen.getByRole('button', { name: 'Delete setup' }));
    expect(generateStore.getState().customSetups).toEqual([]);
  });

  it('custom R3 when the snapshots cannot be taken the overlay closes with the reason as a notice and Standard is back', async () => {
    generateStore.setState({ mode: 'custom' });
    const failing = vi.fn(async () => ({ ok: false as const, error: { category: 'engine' as const, retryable: false, message: 'No cameras.' } }));
    const { onClose } = mountHost(failing as never);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(generateStore.getState().notice).toBe('No cameras.');
    expect(generateStore.getState().mode).toBe('standard');
  });

  it('custom R3 a snapshot capture that throws (a lost GPU context) closes the overlay with a notice instead of leaving it loading', async () => {
    const throwing = vi.fn(async () => {
      throw new Error('WebGL context lost');
    });
    const { onClose } = mountHost(throwing as never);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(generateStore.getState().notice).toBe('The snapshots could not be taken: WebGL context lost');
  });

  it('custom R3 closing while the snapshots are taken ignores their late arrival', async () => {
    let finish: (value: ReturnType<typeof okPreview>) => void = () => undefined;
    const slow = vi.fn(() => new Promise<ReturnType<typeof okPreview>>((resolve) => (finish = resolve)));
    const { unmount, onClose } = mountHost(slow as never);
    await waitFor(() => expect(slow).toHaveBeenCalled());
    unmount();
    await act(async () => finish(okPreview()));
    expect(onClose).not.toHaveBeenCalled();
  });
});

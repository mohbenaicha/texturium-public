// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupOverlayHost } from '../../../src/app/generate/SetupOverlayHost';
import { generateStore, type CustomPlanRecord } from '../../../src/generation';
import { KNOWN_MODELS } from '../../../src/generation/catalog/knownModels';
import type { LoadedModel } from '../../../src/projection/engine';

const names = ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'];
const settings = { provider: 'openai' as const, modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K' as const, quality: 'low' as const };
const plan: CustomPlanRecord = { sheets: [{ cameras: [0, 1, 2], settings }], aux: { settings } };
const capture = async () => ({ ok: true as const, value: { snapshots: names.map((name) => new Blob([name])), measured: { selection: {}, trims: [] } as never } });
const previews = () => [{ aspect: 1, tiles: [] }, { aspect: 1, tiles: [] }];

beforeEach(() => {
  let count = 0;
  URL.createObjectURL = vi.fn(() => `blob:fake/${++count}`);
  URL.revokeObjectURL = vi.fn();
  generateStore.setState({
    mode: 'custom',
    customPlan: plan,
    customSetups: [],
    notice: null,
    atlasRender: 'wireframe',
    tileBorder: true,
    channel: 'normal',
    catalog: { gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] },
    hasKey: { gemini: true, openai: true, openrouter: false },
    maxTextureSize: 4096,
  });
});
afterEach(cleanup);

describe('SetupOverlayHost aux preview (custom R51)', () => {
  it('custom R51 the aux card button asks for the aux sheet of the plan with the panel render and border, and shows the picture', async () => {
    const previewAux = vi.fn(async (_request: unknown, _deps: unknown, runHooks: { onProgress: (update: { fraction: number }) => void }) => {
      runHooks.onProgress({ fraction: 0.5 }); // the preview shows no progress: reporting it changes nothing
      return { ok: true as const, value: new Blob(['aux sheet']) };
    });
    render(<SetupOverlayHost viewport={{ renderer: {}, snapshotLook: () => ({}) } as never} engineModel={{} as LoadedModel} onClose={vi.fn()} capture={capture as never} describePreviews={previews as never} waitForPaint={async () => undefined} previewAux={previewAux as never} />);
    const button = await waitFor(() => {
      const found = within(screen.getByRole('group', { name: 'Auxiliary image' })).getByRole('button', { name: 'Preview atlas' });
      expect((found as HTMLButtonElement).disabled).toBe(false);
      return found;
    });
    fireEvent.click(button);
    expect(await screen.findByRole('dialog', { name: 'Atlas preview' })).toBeTruthy();
    const [request, deps] = previewAux.mock.calls[0] as unknown as [{ plan: CustomPlanRecord; atlasRender: string; tileBorder: boolean }, { maxRenderPx: number; listCanvases: unknown; engine: Record<string, unknown> }];
    expect(request).toEqual({ plan, atlasRender: 'wireframe', tileBorder: true });
    expect(deps.maxRenderPx).toBe(4096);
    expect(typeof deps.listCanvases).toBe('function');
    expect(Object.keys(deps.engine)).toEqual(expect.arrayContaining(['chooseCameras', 'measureTrimRects', 'fitSheet', 'fitAuxGrid', 'captureSheet']));
  });

  it('custom R52 picking an Atlas render in the toolbar sets the panel value and takes the snapshots again with it', async () => {
    const take = vi.fn(capture);
    render(<SetupOverlayHost viewport={{ renderer: {}, snapshotLook: () => ({}) } as never} engineModel={{} as LoadedModel} onClose={vi.fn()} capture={take as never} describePreviews={previews as never} waitForPaint={async () => undefined} />);
    await waitFor(() => expect(take).toHaveBeenCalledTimes(1));
    fireEvent.click(within(document.querySelector('.setup-toolbar') as HTMLElement).getByRole('combobox', { name: 'Atlas render' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Depth' }));
    expect(generateStore.getState().atlasRender).toBe('depth');
    await waitFor(() => expect(take).toHaveBeenCalledTimes(2));
    expect((take.mock.calls[1] as unknown as [unknown, { atlasRender: string }])[1].atlasRender).toBe('depth');
  });

  it('custom R52 while the snapshots are taken again after a render change, the row shows Taking snapshots', async () => {
    let release: () => void = () => undefined;
    const take = vi.fn(async () => { if (take.mock.calls.length > 1) await new Promise<void>((resolve) => { release = resolve; }); return capture(); });
    render(<SetupOverlayHost viewport={{ renderer: {}, snapshotLook: () => ({}) } as never} engineModel={{} as LoadedModel} onClose={vi.fn()} capture={take as never} describePreviews={previews as never} waitForPaint={async () => undefined} />);
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Snapshots' })).queryByRole('status')).toBeNull());
    fireEvent.click(within(document.querySelector('.setup-toolbar') as HTMLElement).getByRole('combobox', { name: 'Atlas render' }));
    fireEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: 'Depth' }));
    expect(await within(screen.getByRole('group', { name: 'Snapshots' })).findByRole('status', { name: 'Taking snapshots' })).toBeTruthy();
    release();
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Snapshots' })).queryByRole('status')).toBeNull());
  });

  it('custom R51 Metal-Roughness has no aux card, so no button', async () => {
    generateStore.setState({ channel: 'metal-rough' });
    render(<SetupOverlayHost viewport={{ renderer: {}, snapshotLook: () => ({}) } as never} engineModel={{} as LoadedModel} onClose={vi.fn()} capture={capture as never} describePreviews={previews as never} waitForPaint={async () => undefined} loadAlbedo={async () => ({ ok: true as const, value: { close: vi.fn() } as never })} />);
    await waitFor(() => expect(within(screen.getByRole('group', { name: 'Snapshots' })).getAllByRole('figure')).toHaveLength(6));
    expect(screen.queryByRole('button', { name: 'Preview atlas' })).toBeNull();
  });
});

// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupOverlayHost } from '../../../src/app/generate/SetupOverlayHost';
import { generateStore } from '../../../src/generation';
import { KNOWN_MODELS } from '../../../src/generation/catalog/knownModels';
import type { LoadedModel } from '../../../src/projection/engine';

const names = ['Front', 'Right', 'Back', 'Left', 'Top', 'Bottom'];
const okPreview = () => ({ ok: true as const, value: { snapshots: names.map((name) => new Blob([name])), measured: { selection: {}, trims: [] } as never } });

function mountHost(loadAlbedo: () => Promise<unknown>, capture = vi.fn<(deps: unknown, request: unknown) => Promise<ReturnType<typeof okPreview>>>(async () => okPreview())) {
  const onClose = vi.fn();
  render(
    <SetupOverlayHost
      viewport={{ renderer: {} as never, snapshotLook: () => ({}) as never }}
      engineModel={{} as LoadedModel}
      onClose={onClose}
      capture={capture as never}
      describePreviews={(() => []) as never}
      waitForPaint={async () => undefined}
      loadAlbedo={loadAlbedo as never}
    />,
  );
  return { onClose, capture };
}

beforeEach(() => {
  let count = 0;
  URL.createObjectURL = vi.fn(() => `blob:fake/${++count}`);
  URL.revokeObjectURL = vi.fn();
  generateStore.setState({
    mode: 'custom',
    channel: 'albedo',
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

describe('SetupOverlayHost for Metal-Roughness (mask-generation R23)', () => {
  it('mask-generation R23 the snapshots are drawn from the albedo, whatever render and border the panel has, and the albedo is closed afterwards', async () => {
    generateStore.setState({ channel: 'metal-rough', atlasRender: 'wireframe', tileBorder: true });
    const albedo = { close: vi.fn() };
    const load = vi.fn(async () => ({ ok: true as const, value: albedo }));
    const { capture } = mountHost(load);
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    expect(capture.mock.calls[0]![1]).toMatchObject({ albedo });
    await waitFor(() => expect(albedo.close).toHaveBeenCalledTimes(1));
  });

  it('mask-generation R23 an albedo that cannot be read closes the overlay with its message and switches back to Standard', async () => {
    generateStore.setState({ channel: 'metal-rough' });
    const load = vi.fn(async () => ({ ok: false as const, error: { category: 'engine', retryable: false, message: 'The albedo picture could not be read.' } }));
    const { onClose, capture } = mountHost(load);
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(capture).not.toHaveBeenCalled();
    expect(generateStore.getState().notice).toBe('The albedo picture could not be read.');
    expect(generateStore.getState().mode).toBe('standard');
  });

  it('mask-generation R23 the Albedo channel never reads the albedo and keeps its own render', async () => {
    generateStore.setState({ channel: 'albedo', atlasRender: 'depth' });
    const load = vi.fn();
    const { capture } = mountHost(load);
    await waitFor(() => expect(capture).toHaveBeenCalledTimes(1));
    expect(load).not.toHaveBeenCalled();
    expect(capture.mock.calls[0]![1]).toEqual({ atlasRender: 'depth', tileBorder: false });
  });
});

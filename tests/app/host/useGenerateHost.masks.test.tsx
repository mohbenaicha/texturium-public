// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import type { MaskOutcome, MaskRunDeps, MaskRunInputs } from '../../../src/app/generate/runMaskGenerate';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const picture = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 8, height: 8, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string): SlotRecord => ({ materialIndex, materialName: `M${materialIndex}`, channel: 'albedo', pictureId });
const MATERIALS = [{ index: 0, name: 'M0' }, { index: 1, name: 'M1' }];

function harness() {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  s.setHasKey('gemini', true);
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  const runs: { inputs: MaskRunInputs; deps: MaskRunDeps; finish: (outcome: MaskOutcome) => void }[] = [];
  const runMask = vi.fn((inputs: MaskRunInputs, deps: MaskRunDeps) => new Promise<MaskOutcome>((resolve) => void runs.push({ inputs, deps, finish: resolve })));
  const runAlbedo = vi.fn();
  const runNormal = vi.fn();
  const ensureMasksPackage = vi.fn(async () => undefined);
  const previewAtlas = vi.fn(async () => ({ ok: true as const, value: new Blob(['grey']) }));
  const previewMaskAtlas = vi.fn(async () => ({ ok: true as const, value: new Blob(['colour']) }));
  const host = { enterGenerated: vi.fn(() => true), open: null, busy: false };
  const backends = { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), keys: { ensureUnlocked: vi.fn(), resolveKey: vi.fn() }, keysLoaded: true };
  const store = { name: 'store', loadAppSettings: vi.fn(async () => DEFAULT_APP_SETTINGS) };
  const options = {
    store,
    projectId: 'a',
    panel,
    backends,
    viewport: { renderer: { name: 'renderer' }, snapshotLook: vi.fn() },
    engineModel: { name: 'model' },
    project: { ...sampleProjectRecord(), mesh: { ...sampleProjectRecord().mesh, uvSource: 'file' }, pictures: [picture('a')], slots: [slot(0, 'a'), slot(1, 'a')] },
    materials: MATERIALS,
    host,
    canWrite: true,
    reloadModel: vi.fn(async () => null),
    ensureMasksPackage,
    runLog: createRunLogStore().getState(),
    deps: { runMask, run: runAlbedo, runNormal, previewAtlas, previewMaskAtlas, maskMatching: { name: 'matching' }, engine: { name: 'engine' }, makePreview: vi.fn(async (blob: Blob) => blob), decodeImage: vi.fn(), waitForPaint: vi.fn(), newId: () => 'id', now: () => new Date(0) },
  } as unknown as GenerateHostOptions;
  return { panel, runMask, runAlbedo, runNormal, runs, ensureMasksPackage, backends, store, options, previewAtlas, previewMaskAtlas };
}

describe('useGenerateHost: the atlas preview of Metal-Roughness (mask-generation R23)', () => {
  it('mask-generation R23 the eye of Metal-Roughness previews the mask atlas (albedo, no tile border) at the atlas size, not the grey one', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    act(() => h.panel.getState().setChannel('metal-rough'));
    const outcome = await hook.result.current.onPreviewAtlas();
    expect(outcome.ok).toBe(true);
    expect(h.previewAtlas).not.toHaveBeenCalled();
    expect(h.previewMaskAtlas).toHaveBeenCalledTimes(1);
    const [request, deps] = h.previewMaskAtlas.mock.calls[0] as unknown as [{ projectId: string; atlasSizePx: number; materials: unknown[] }, { store: unknown; engine: unknown }];
    expect(request).toMatchObject({ projectId: 'a', materials: [{ materialIndex: 0, materialName: 'M0' }, { materialIndex: 1, materialName: 'M1' }] });
    expect(request.atlasSizePx).toBeGreaterThan(0);
    expect(deps.store).toBe(h.store);
  });

  it('mask-generation R23 the Albedo channel\'s eye still previews the render the panel has', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    await hook.result.current.onPreviewAtlas();
    expect(h.previewAtlas).toHaveBeenCalledTimes(1);
    expect(h.previewMaskAtlas).not.toHaveBeenCalled();
  });
});

describe('useGenerateHost: the mask run (mask-generation R3, R5, R11)', () => {
  it('mask-generation R3 Generate masks starts the mask run, not the albedo or normal run, with the app\'s store, keys, engine, matching data and the masks package question', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    act(() => h.panel.getState().setChannel('metal-rough'));
    act(() => h.panel.getState().setEnhancer({ provider: 'gemini', modelId: 'gemini-3.8-flash' }));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runMask).toHaveBeenCalledTimes(1));
    expect(h.runAlbedo).not.toHaveBeenCalled();
    expect(h.runNormal).not.toHaveBeenCalled();
    const { deps, inputs } = h.runs[0]!;
    expect(inputs).toMatchObject({ projectId: 'a', materials: [{ materialIndex: 0, materialName: 'M0' }, { materialIndex: 1, materialName: 'M1' }] });
    expect(deps.store).toBe(h.store);
    expect(deps.keys).toBe(h.backends.keys);
    expect(deps.ensureMasksPackage).toBe(h.ensureMasksPackage);
    expect(deps.matching).toEqual({ name: 'matching' });
  });

  it('mask-generation R11 a failed mask run is retried by Retry with its checkpoint, and Cancel aborts the open request', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    act(() => h.panel.getState().setChannel('metal-rough'));
    act(() => h.panel.getState().setEnhancer({ provider: 'gemini', modelId: 'gemini-3.8-flash' }));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    act(() => hook.result.current.onCancel());
    expect(h.runs[0]!.deps.signal.aborted).toBe(true);
    await act(async () => h.runs[0]!.finish({ ok: false, error: { category: 'engine', retryable: true, message: 'boom' }, step: 'generate', checkpoint: { components: [{ name: 'a', description: 'b', location: 'c' }] } }));
    act(() => h.panel.getState().setChannel('metal-rough'));
    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.runs[1]!.inputs.resume?.components).toHaveLength(1);
  });
});

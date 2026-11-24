// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import type { MaskCustomDeps, MaskCustomInputs, MaskCustomOutcome } from '../../../src/app/generate/runMaskCustomGenerate';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { PictureRecord, SlotRecord } from '../../../src/projects/records/pictureRecords';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const picture = (id: string): PictureRecord => ({ id, channel: 'albedo', blobKey: `pictures/${id}.png`, width: 8, height: 8, createdAt: '2026-11-20T10:00:00.000Z', origin: { kind: 'bake', setId: 's' } });
const slot = (materialIndex: number, pictureId: string): SlotRecord => ({ materialIndex, materialName: `M${materialIndex}`, channel: 'albedo', pictureId });
const MATERIALS = [{ index: 0, name: 'M0' }, { index: 1, name: 'M1' }];
const settings = { provider: 'gemini' as const, modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K' as const, quality: null };
const PLAN = { sheets: [{ cameras: [0, 1, 2], settings }, { cameras: [3, 4, 5], settings }], aux: null };

function harness() {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  s.setHasKey('gemini', true);
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  const runs: { inputs: MaskCustomInputs; deps: MaskCustomDeps; finish: (outcome: MaskCustomOutcome) => void }[] = [];
  const runMaskCustom = vi.fn((inputs: MaskCustomInputs, deps: MaskCustomDeps) => new Promise<MaskCustomOutcome>((resolve) => void runs.push({ inputs, deps, finish: resolve })));
  const runMask = vi.fn();
  const runCustom = vi.fn();
  const ensureMasksPackage = vi.fn(async () => undefined);
  const host = { enterGenerated: vi.fn(() => true), open: null, busy: false };
  const backends = { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), keys: { ensureUnlocked: vi.fn(), resolveKey: vi.fn() }, keysLoaded: true };
  const store = { name: 'store', loadAppSettings: vi.fn(async () => DEFAULT_APP_SETTINGS) };
  const captureLabelledSheet = vi.fn();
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
    deps: { runMaskCustom, runMask, runCustom, maskMatching: { name: 'matching' }, engine: { name: 'engine', captureLabelledSheet }, customEngine: { name: 'custom-engine' }, makePreview: vi.fn(async (blob: Blob) => blob), decodeImage: vi.fn(), waitForPaint: vi.fn(), newId: () => 'id', now: () => new Date(0) },
  } as unknown as GenerateHostOptions;
  const prepare = () => {
    act(() => panel.getState().setChannel('metal-rough'));
    act(() => panel.getState().setMode('custom'));
    act(() => panel.getState().confirmCustomPlan(PLAN));
    act(() => panel.getState().setEnhancer({ provider: 'gemini', modelId: 'gemini-3.8-flash' }));
  };
  return { panel, runMaskCustom, runMask, runCustom, runs, ensureMasksPackage, backends, store, captureLabelledSheet, options, prepare };
}

describe('useGenerateHost: the custom mask run (mask-generation R17, R21, R22)', () => {
  it('mask-generation R17 Generate masks in custom mode starts the custom mask run, not the standard mask or albedo custom run, with the app\'s store, keys, matching data and the labelled-sheet engine', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    h.prepare();
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runMaskCustom).toHaveBeenCalledTimes(1));
    expect(h.runMask).not.toHaveBeenCalled();
    expect(h.runCustom).not.toHaveBeenCalled();
    const { deps, inputs } = h.runs[0]!;
    expect(inputs.plan).toEqual(PLAN);
    expect(inputs.materials).toHaveLength(2);
    expect(deps.store).toBe(h.store);
    expect(deps.keys).toBe(h.backends.keys);
    expect(deps.ensureMasksPackage).toBe(h.ensureMasksPackage);
    expect(deps.matching).toEqual({ name: 'matching' });
    expect(deps.engine.captureLabelledSheet).toBe(h.captureLabelledSheet);
  });

  it('mask-generation R22 a failed custom mask run is retried by Retry with its checkpoint and shows no Keep without when no image came back; Cancel aborts the open request', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    h.prepare();
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    act(() => hook.result.current.onCancel());
    expect(h.runs[0]!.deps.signal.aborted).toBe(true);
    await act(async () => h.runs[0]!.finish({ ok: false, error: { category: 'engine', retryable: true, message: 'boom' }, step: 'generate', failedSheets: [1], checkpoint: { sheets: [], components: [{ name: 'a', description: 'b', location: 'c' }] } }));
    expect(h.panel.getState().failedSheets).toEqual([]);
    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.runs[1]!.inputs.resume?.components).toHaveLength(1);
  });

  it('mask-generation R22 Keep without starts a custom mask run with keepWithout and the failed run\'s checkpoint, and Retry still starts one without it', async () => {
    const h = harness();
    const hook = renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
    h.prepare();
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    const checkpoint = { sheets: [{ image: {}, captured: {} }, {}], components: [], describedBy: { provider: 'gemini', modelId: 'gemini-3.8-flash' }, used: { plan: PLAN, prompt: '', enhancerImageMaxPx: 1024 } } as never;
    const failed: MaskCustomOutcome = { ok: false, error: { category: 'engine', retryable: true, message: 'boom' }, step: 'generate', failedSheets: [1], checkpoint };
    await act(async () => h.runs[0]!.finish(failed));
    expect(h.panel.getState().failedSheets).toEqual([1]);

    act(() => hook.result.current.onKeepWithout());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.runs[1]!.inputs).toMatchObject({ keepWithout: true, resume: checkpoint });
    await act(async () => h.runs[1]!.finish(failed));

    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(3));
    expect(h.runs[2]!.inputs.keepWithout).toBeUndefined();
  });
});

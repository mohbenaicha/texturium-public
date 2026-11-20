// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CustomCheckpoint, CustomGenerateDeps, CustomGenerateInputs, CustomOutcome } from '../../../src/app/generate/customTypes';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import type { CustomPlanRecord, RunError, SheetSettings } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const SUNBURST: SheetSettings = { provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', quality: 'low' };
const PLAN: CustomPlanRecord = { sheets: [{ cameras: [0], settings: SUNBURST }, { cameras: [1], settings: SUNBURST }], aux: null };
const SET = { id: 'set-1' } as never;
const failed: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };
const checkpoint: CustomCheckpoint = { sheets: [{}, {}], enhancedPrompt: 'e' };

function harness() {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] });
  s.setHasKey('openai', true);
  s.setHasKey('gemini', true);
  s.selectModel('openai', 'gpt-image-2.5-sunburst');
  s.setPrompt('a mossy stone');
  s.setMode('custom');
  s.confirmCustomPlan(PLAN);
  const session = { dispose: vi.fn() };
  const runs: { inputs: CustomGenerateInputs; deps: CustomGenerateDeps; finish: (outcome: CustomOutcome) => void }[] = [];
  const runCustom = vi.fn(
    (inputs: CustomGenerateInputs, deps: CustomGenerateDeps) =>
      new Promise<CustomOutcome>((resolve) => {
        runs.push({ inputs, deps, finish: resolve });
      }),
  );
  const run = vi.fn();
  const host = { enterGenerated: vi.fn(() => true), open: null, busy: false };
  const customEngine = { name: 'custom engine' };
  const options = {
    store: { name: 'store', loadAppSettings: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS, enhancerImageMaxPx: 512 as const, referenceImageMaxPx: 2048 as const })) },
    projectId: 'a',
    panel,
    backends: { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), keys: { ensureUnlocked: vi.fn(), resolveKey: vi.fn() }, keysLoaded: true },
    viewport: { renderer: { name: 'renderer' }, snapshotLook: () => ({ name: 'look' }) },
    engineModel: { name: 'model' },
    project: { ...sampleProjectRecord(), mesh: { ...sampleProjectRecord().mesh, uvSource: 'file' } },
    host,
    canWrite: true,
    reloadModel: vi.fn(async () => null),
    runLog: createRunLogStore().getState(),
    deps: { run, runCustom, runUv: vi.fn(), previewAtlas: vi.fn(), engine: { name: 'engine' }, customEngine, decodeImage: vi.fn(), scaleImage: vi.fn(), makePreview: vi.fn(async (blob: Blob) => blob), newId: () => 'id', now: () => new Date(0) },
  } as unknown as GenerateHostOptions;
  return { panel, session, runs, run, runCustom, host, customEngine, options };
}

const render = (h: ReturnType<typeof harness>) => renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
const kept = (session: unknown): CustomOutcome => ({ ok: true, value: { set: SET, session: session as never, enhancedPrompt: 'e' } });
const failure = (failedSheets: number[]): CustomOutcome => ({ ok: false, error: failed, step: 'generate', checkpoint, failedSheets });

describe('useGenerateHost: custom mode (custom R13-R20, R29)', () => {
  it('custom R13 Generate in custom mode runs the custom flow with the panel\'s plan, the app\'s engine and the model list, not the standard flow', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    expect(h.run).not.toHaveBeenCalled();
    expect(h.runs[0]?.inputs).toMatchObject({ projectId: 'a', plan: PLAN, prompt: 'a mossy stone', enhancerImageMaxPx: 512, referenceImageMaxPx: 2048 });
    expect(h.runs[0]?.deps).toMatchObject({ renderer: { name: 'renderer' }, model: { name: 'model' }, engine: h.customEngine, store: { name: 'store' } });
    expect(h.runs[0]?.deps.models.sizeOf(SUNBURST)).toBe(1024);
    await act(async () => h.runs[0]?.finish(kept(h.session)));
    expect(h.host.enterGenerated).toHaveBeenCalledWith(SET, h.session);
    expect(h.panel.getState().status).toBe('idle');
  });

  it('custom R18 Retry after a failure runs the custom flow again with the checkpoint', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0]?.finish(failure([1])));
    expect(h.panel.getState()).toMatchObject({ status: 'failed', failedSheets: [1] });
    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.runs[1]?.inputs.resume).toBe(checkpoint);
    expect(h.runs[1]?.inputs.keepWithout).toBeUndefined();
  });

  it('custom R29 Keep without runs the custom flow with the checkpoint and keepWithout, and a Generate after it starts fresh', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0]?.finish(failure([1])));
    act(() => hook.result.current.onKeepWithout());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.runs[1]?.inputs).toMatchObject({ resume: checkpoint, keepWithout: true });
    await act(async () => h.runs[1]?.finish(failure([1])));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(3));
    expect(h.runs[2]?.inputs.resume).toBeUndefined();
    expect(h.runs[2]?.inputs.keepWithout).toBeUndefined();
  });

  it('custom R29 Keep without with no failed run does nothing', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onKeepWithout());
    await act(async () => undefined);
    expect(h.runs).toHaveLength(0);
  });

  it('custom R16 Cancel aborts the custom run', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    act(() => hook.result.current.onCancel());
    expect(h.runs[0]?.deps.signal.aborted).toBe(true);
  });

  it('custom R18 leaving the project aborts the custom run and its late result writes nothing to the panel', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    hook.rerender({ ...h.options, projectId: 'b' });
    expect(h.runs[0]?.deps.signal.aborted).toBe(true);
    await act(async () => h.runs[0]?.finish(kept(h.session)));
    expect(h.session.dispose).toHaveBeenCalledTimes(1);
    expect(h.host.enterGenerated).not.toHaveBeenCalled();
  });
});

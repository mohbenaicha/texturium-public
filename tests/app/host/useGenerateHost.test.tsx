// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GenerateCheckpoint, GenerateDeps, GenerateInputs, GenerateOutcome } from '../../../src/app/generateFlow';
import type { GenerateUvActionDeps } from '../../../src/app/generateUvAction';
import { useGenerateHost, type GenerateHostOptions } from '../../../src/app/host/useGenerateHost';
import { createGenerateStore, KNOWN_MODELS } from '../../../src/generation';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { DEFAULT_APP_SETTINGS } from '../../../src/projects/records/appSettingsRecord';
import type { RunError } from '../../../src/generation';
import { sampleProjectRecord } from '../../projects/projectFixtures';

afterEach(cleanup);

const SET = { id: 'set-1' } as never;
const failed: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };

function harness(patch: Partial<GenerateHostOptions> = {}) {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  s.setHasKey('gemini', true);
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  s.setPrompt('a mossy stone');
  const logStore = createRunLogStore();
  const session = { dispose: vi.fn() };
  const runs: { inputs: GenerateInputs; deps: GenerateDeps; finish: (outcome: GenerateOutcome) => void }[] = [];
  const run = vi.fn(
    (inputs: GenerateInputs, deps: GenerateDeps) =>
      new Promise<GenerateOutcome>((resolve) => {
        runs.push({ inputs, deps, finish: resolve });
      }),
  );
  const uvRuns: { options: unknown; deps: GenerateUvActionDeps; finish: () => void }[] = [];
  const runUv = vi.fn(
    (_projectId: string, options: unknown, deps: GenerateUvActionDeps) =>
      new Promise<void>((resolve) => {
        uvRuns.push({ options, deps, finish: resolve });
      }),
  );
  const previewAtlas = vi.fn<(inputs: unknown, deps: unknown) => Promise<{ ok: true; value: Blob }>>(async () => ({ ok: true, value: new Blob(['atlas']) }));
  const host = { enterGenerated: vi.fn(() => true), open: null, busy: false };
  const backends = { createImageGenerator: vi.fn(), createPromptEnhancer: vi.fn(), keys: { ensureUnlocked: vi.fn(), resolveKey: vi.fn() }, keysLoaded: true };
  const options = {
    store: { name: 'store', loadAppSettings: vi.fn(async () => ({ ...DEFAULT_APP_SETTINGS, enhancerImageMaxPx: 512 as const, referenceImageMaxPx: 2048 as const })) },
    projectId: 'a',
    panel,
    backends,
    viewport: { renderer: { name: 'renderer' }, snapshotLook: () => ({ name: 'look' }) },
    engineModel: { name: 'model' },
    project: { ...sampleProjectRecord(), mesh: { ...sampleProjectRecord().mesh, uvSource: 'file' } },
    host,
    canWrite: true,
    reloadModel: vi.fn<GenerateHostOptions['reloadModel']>(async () => null),
    runLog: logStore.getState(),
    deps: { run, runUv, previewAtlas, engine: { name: 'engine' }, decodeImage: vi.fn(), scaleImage: vi.fn(), makePreview: vi.fn(async (blob: Blob) => blob), newId: () => 'id', now: () => new Date(0) },
    ...patch,
  } as unknown as GenerateHostOptions;
  return { panel, logStore, session, run, runs, runUv, uvRuns, previewAtlas, host, backends, options };
}

const render = (h: ReturnType<typeof harness>) => renderHook((props: GenerateHostOptions) => useGenerateHost(props), { initialProps: h.options });
const ok = (session: unknown): GenerateOutcome => ({ ok: true, value: { set: SET, session: session as never, enhancedPrompt: 'e', droppedAuxIds: [] } });

describe('useGenerateHost: scene state (generate R18, R20)', () => {
  it('R18 R20 tells the panel whether a model with UVs is loaded, the project is read-only, a set is open and a set is being entered', () => {
    const h = harness({});
    const hook = render(h);
    expect(h.panel.getState()).toMatchObject({ hasModel: true, hasUvs: true, readOnly: false, setOpen: false, setBusy: false });
    hook.rerender({ ...h.options, canWrite: false, host: { ...h.host, open: {} as never, busy: true } as never, project: { ...h.options.project!, mesh: { ...h.options.project!.mesh, uvSource: 'none' } } });
    expect(h.panel.getState()).toMatchObject({ hasModel: true, hasUvs: false, readOnly: true, setOpen: true, setBusy: true });
  });

  it('R20 no model is loaded until the project and the engine model are there', () => {
    const h = harness({ engineModel: null });
    render(h);
    expect(h.panel.getState().hasModel).toBe(false);
  });
});

describe('useGenerateHost: the enhancer snapshot (generate R41)', () => {
  const snapshot = {
    key: { provider: 'gemini' as const, modelId: 'gemini-3.8-flash', level: 'low', text: 'text', atlasSizePx: 2048, atlasRender: 'grey' as const, tileBorder: true, overviewCameras: [] },
    atlasFingerprint: 'fp',
    enhancedPrompt: 'kept',
  };

  it('R41 opening another project drops the snapshot, and the same project keeps it', () => {
    const h = harness();
    const hook = render(h);
    act(() => h.panel.getState().setEnhancerSnapshot(snapshot));
    hook.rerender({ ...h.options });
    expect(h.panel.getState().enhancerSnapshot).toBe(snapshot);
    hook.rerender({ ...h.options, projectId: 'b' });
    expect(h.panel.getState().enhancerSnapshot).toBeNull();
  });

  it('R41 the run gets the app\'s image fingerprint function', async () => {
    const fingerprintImage = vi.fn();
    const h = harness();
    const hook = render({ ...h, options: { ...h.options, deps: { ...h.options.deps!, fingerprintImage } } });
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    expect(h.runs[0]?.deps.fingerprintImage).toBe(fingerprintImage);
  });
});

describe('useGenerateHost: Generate, Cancel and Retry (generate R19)', () => {
  it('R19 Generate runs with the panel\'s fields and the app\'s renderer, model, backends, keys and store, and enters the set', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    expect(h.runs[0]?.inputs).toMatchObject({ projectId: 'a', prompt: 'a mossy stone', enhancerImageMaxPx: 512, referenceImageMaxPx: 2048 }); // R29: the sizes saved on the Settings page
    expect(h.runs[0]?.deps).toMatchObject({ renderer: { name: 'renderer' }, model: { name: 'model' }, store: { name: 'store' }, keys: h.backends.keys, createImageGenerator: h.backends.createImageGenerator });
    await act(async () => h.runs[0]?.finish(ok(h.session)));
    expect(h.host.enterGenerated).toHaveBeenCalledWith(SET, h.session);
    expect(h.panel.getState().status).toBe('idle');
  });

  it('R19 does nothing while the viewport or the engine model is not ready', async () => {
    const h = harness({ viewport: null });
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await act(async () => undefined);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.panel.getState().status).toBe('idle');
  });

  it('R10 R19 Cancel aborts the run and the panel returns to idle with no error', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    act(() => hook.result.current.onCancel());
    expect(h.runs[0]?.deps.signal.aborted).toBe(true);
    await act(async () => h.runs[0]?.finish({ ok: false, error: { category: 'aborted', retryable: false, message: 'Cancelled.' }, step: 'generate', checkpoint: {} }));
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null });
  });

  it('R9 R19 Retry resumes from the failed run\'s checkpoint, and Generate afterwards starts anew', async () => {
    const h = harness();
    const hook = render(h);
    const checkpoint: GenerateCheckpoint = { enhancedPrompt: 'enhanced' };
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0]?.finish({ ok: false, error: failed, step: 'generate', checkpoint }));
    expect(h.panel.getState().status).toBe('failed');

    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.runs[1]?.inputs.resume).toBe(checkpoint);
    await act(async () => h.runs[1]?.finish({ ok: false, error: failed, step: 'generate', checkpoint }));

    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(3));
    expect(h.runs[2]?.inputs.resume).toBeUndefined();
  });

  it('R25 R19 a run writes a row of the open project to the run log, and Retry continues that row instead of adding one', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    expect(h.logStore.getState().records).toMatchObject([{ projectId: 'a', outcome: 'running', prompt: 'a mossy stone' }]);
    const rowId = h.logStore.getState().records[0]?.id;
    await act(async () => h.runs[0]?.finish({ ok: false, error: failed, step: 'generate', checkpoint: { enhancedPrompt: 'e' } }));
    expect(h.logStore.getState().records).toMatchObject([{ id: rowId, outcome: 'failed', errorMessage: 'The provider failed.' }]);

    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.logStore.getState().records).toMatchObject([{ id: rowId, outcome: 'running' }]);
    await act(async () => h.runs[1]?.finish(ok(h.session)));
    expect(h.logStore.getState().records).toMatchObject([{ id: rowId, outcome: 'done' }]);
  });

  it('R25 R19 Generate after a failure starts a new row, and the failed one stays', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0]?.finish({ ok: false, error: failed, step: 'generate', checkpoint: {} }));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    expect(h.logStore.getState().records.map((record) => record.outcome)).toEqual(['running', 'failed']);
  });

  it('R19 a success drops the kept checkpoint, so a later Retry starts a new run', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    await act(async () => h.runs[0]?.finish({ ok: false, error: failed, step: 'generate', checkpoint: { enhancedPrompt: 'x' } }));
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(2));
    await act(async () => h.runs[1]?.finish(ok(h.session)));
    act(() => hook.result.current.onRetry());
    await waitFor(() => expect(h.runs).toHaveLength(3));
    expect(h.runs[2]?.inputs.resume).toBeUndefined();
  });
});

describe('useGenerateHost: leaving the project (generate R19)', () => {
  it('R19 closing the view aborts the run', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    hook.unmount();
    expect(h.runs[0]?.deps.signal.aborted).toBe(true);
  });

  it('R19 opening another project aborts the run, and its late result writes nothing to the panel', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    hook.rerender({ ...h.options, projectId: 'b' });
    expect(h.runs[0]?.deps.signal.aborted).toBe(true);
    h.panel.getState().setPrompt('project b prompt');
    await act(async () => h.runs[0]?.finish(ok(h.session)));
    expect(h.host.enterGenerated).not.toHaveBeenCalled();
    expect(h.session.dispose).toHaveBeenCalled();
    expect(h.panel.getState().prompt).toBe('project b prompt');
  });

  it('R19 A, then B, then A again: the first visit\'s run still writes nothing', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerate());
    await waitFor(() => expect(h.runs).toHaveLength(1));
    hook.rerender({ ...h.options, projectId: 'b' });
    hook.rerender({ ...h.options, projectId: 'a' });
    await act(async () => h.runs[0]?.finish({ ok: false, error: failed, step: 'generate', checkpoint: {} }));
    expect(h.panel.getState().error).toBeNull();
    expect(h.panel.getState().status).toBe('running');
  });
});

describe('useGenerateHost: Generate UV (generate R17, R19)', () => {
  it('R17 Generate UV runs the unwrap for this project with the chosen options and the app\'s store', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerateUv({ resolution: 2048, paddingTexels: 3 }));
    await waitFor(() => expect(h.uvRuns).toHaveLength(1));
    expect(h.runUv.mock.calls[0]?.[0]).toBe('a');
    expect(h.uvRuns[0]?.options).toEqual({ resolution: 2048, paddingTexels: 3 });
    expect(h.uvRuns[0]?.deps).toMatchObject({ store: { name: 'store' } });
  });

  it('R17 the model is shown again after the unwrap by reloading the project', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerateUv({ resolution: 2048, paddingTexels: 3 }));
    await waitFor(() => expect(h.uvRuns).toHaveLength(1));
    await act(async () => h.uvRuns[0]?.deps.showModel({} as never));
    expect(h.options.reloadModel).toHaveBeenCalledTimes(1);
  });

  it('R17 the unwrap only counts as shown once the reload has finished, and a model that could not be shown makes showModel fail', async () => {
    const h = harness();
    let finish: (problem: string | null) => void = () => undefined;
    h.options.reloadModel = vi.fn(() => new Promise<string | null>((resolve) => (finish = resolve)));
    const hook = render(h);
    act(() => hook.result.current.onGenerateUv({ resolution: 2048, paddingTexels: 3 }));
    await waitFor(() => expect(h.uvRuns).toHaveLength(1));
    let outcome = 'pending';
    const shown = h.uvRuns[0]!.deps.showModel({} as never).then(
      () => (outcome = 'shown'),
      () => (outcome = 'failed'),
    );
    await Promise.resolve();
    expect(outcome).toBe('pending');
    finish('This model could not be read.');
    await shown;
    expect(outcome).toBe('failed');
  });

  it('R19 an unwrap goes on after the project is left: it is not aborted, and its panel guard turns false', async () => {
    const h = harness();
    const hook = render(h);
    act(() => hook.result.current.onGenerateUv({ resolution: 2048, paddingTexels: 3 }));
    await waitFor(() => expect(h.uvRuns).toHaveLength(1));
    expect(h.uvRuns[0]?.deps.isActiveProject()).toBe(true);
    hook.rerender({ ...h.options, projectId: 'b' });
    expect(h.uvRuns[0]?.deps.isActiveProject()).toBe(false);
    hook.rerender({ ...h.options, projectId: 'a' });
    expect(h.uvRuns[0]?.deps.isActiveProject()).toBe(false);
  });
});

describe('useGenerateHost: atlas preview (generate R38)', () => {
  it('R38 the preview captures with the panel\'s atlas size and render, the app\'s renderer and model and the viewport\'s look, and returns the PNG', async () => {
    const h = harness();
    h.panel.getState().setAtlasKey('2K');
    h.panel.getState().setAtlasRender('viewport');
    const hook = render(h);
    let result: unknown;
    await act(async () => {
      result = await hook.result.current.onPreviewAtlas();
    });
    expect(h.previewAtlas).toHaveBeenCalledTimes(1);
    expect(h.previewAtlas.mock.calls[0]?.[0]).toEqual({ atlasSizePx: 2048, atlasRender: 'viewport', tileBorder: true });
    expect(h.previewAtlas.mock.calls[0]?.[1]).toMatchObject({ renderer: { name: 'renderer' }, model: { name: 'model' } });
    expect(result).toMatchObject({ ok: true });
    expect(h.run).not.toHaveBeenCalled();
    expect(h.logStore.getState().records).toHaveLength(0);
  });

  it('R38 without the viewport or the engine model the preview answers with a message and captures nothing', async () => {
    const h = harness({ viewport: null });
    const hook = render(h);
    let result: unknown;
    await act(async () => {
      result = await hook.result.current.onPreviewAtlas();
    });
    expect(result).toMatchObject({ ok: false });
    expect(h.previewAtlas).not.toHaveBeenCalled();
  });
});

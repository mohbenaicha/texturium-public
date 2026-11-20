import { describe, expect, it, vi } from 'vitest';
import { buildGenerateInputs as buildInputsWithSizes } from '../../src/app/buildGenerateInputs';
import { runGenerateAction, type GenerateActionDeps } from '../../src/app/generateAction';
import type { GenerateCheckpoint, GenerateDeps, GenerateInputs, GenerateOutcome } from '../../src/app/generateFlow';
import { createGenerateStore, KNOWN_MODELS } from '../../src/generation';
import type { ReferenceImage, RunError } from '../../src/generation';
import { createRunLogStore } from '../../src/generation/runLogStore';

const image = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 4, height: 4, blob: new Blob([id]) });

function readyPanel() {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [], openrouter: [] });
  s.setSceneState({ hasModel: true, hasUvs: true });
  s.setHasKey('gemini', true);
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  s.setPrompt('a mossy stone');
  s.addReferences([image('r1'), image('r2')]);
  return panel;
}

const buildGenerateInputs = (projectId: string, state: Parameters<typeof buildInputsWithSizes>[1], resume?: Parameters<typeof buildInputsWithSizes>[3]) =>
  buildInputsWithSizes(projectId, state, { enhancerImageMaxPx: 1024, referenceImageMaxPx: null }, resume);

describe('buildGenerateInputs (R19)', () => {
  it('R19 takes the prompt, references in order, model, output size, atlas size, quality and the picked enhancer from the panel', () => {
    const panel = readyPanel();
    panel.getState().setAtlasKey('4K');
    const inputs = buildGenerateInputs('p1', panel.getState());
    expect(inputs).toMatchObject({ projectId: 'p1', prompt: 'a mossy stone', provider: 'gemini', modelId: 'gemini-nano-banana-2.1', atlasSizePx: 4096 });
    expect(inputs?.sizePx).toBeGreaterThan(0);
    expect(inputs?.resolutionKey).toBe(panel.getState().resolutionKey);
    expect(inputs?.quality).toBe(panel.getState().quality);
    expect(inputs?.references).toHaveLength(2);
    expect(inputs?.enhancer.provider).toBe('gemini');
    expect(inputs?.resume).toBeUndefined();
  });

  it('R19 passes the checkpoint to resume from', () => {
    const resume: GenerateCheckpoint = { enhancedPrompt: 'enhanced' };
    expect(buildGenerateInputs('p1', readyPanel().getState(), resume)?.resume).toBe(resume);
  });

  it('R19 the Settings enhancer is used when one is chosen', () => {
    const panel = readyPanel();
    panel.getState().setEnhancer({ provider: 'openai', modelId: 'gpt-6-astra' });
    expect(buildGenerateInputs('p1', panel.getState())?.enhancer).toEqual({ provider: 'openai', modelId: 'gpt-6-astra' });
  });

  it('R8 R19 the enhancer model\'s table level goes with the inputs: none for gpt-6-luna, low for the Gemini fallback', () => {
    const panel = readyPanel();
    expect(buildGenerateInputs('p1', panel.getState())?.enhancerLevel).toBe('low'); // default: no OpenAI key, so Gemini 3.8 Flash
    panel.getState().setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai'), openrouter: [] });
    panel.getState().setEnhancer({ provider: 'openai', modelId: 'gpt-6-luna' });
    expect(buildGenerateInputs('p1', panel.getState())?.enhancerLevel).toBe('none');
  });

  it('R8 R19 an enhancer model with no table level, or not in the list, gives null', () => {
    const panel = readyPanel();
    panel.getState().setEnhancer({ provider: 'gemini', modelId: 'gemini-3.5-flash-lite' });
    expect(buildGenerateInputs('p1', panel.getState())?.enhancerLevel).toBeNull();
    panel.getState().setEnhancer({ provider: 'openai', modelId: 'gpt-6-astra' }); // the openai catalog is empty here
    expect(buildGenerateInputs('p1', panel.getState())?.enhancerLevel).toBeNull();
  });

  it('R19 is null when no model is chosen or the chosen one is not in the list', () => {
    expect(buildGenerateInputs('p1', createGenerateStore().getState())).toBeNull();
    const panel = readyPanel();
    panel.getState().setCatalog({ gemini: [], openai: [], openrouter: [] });
    expect(buildGenerateInputs('p1', panel.getState())).toBeNull();
  });
});

const SET = { id: 'set-1' } as never;
const aborted: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };
const failed: RunError = { category: 'server', retryable: true, message: 'The provider failed.' };

function setup(outcome: GenerateOutcome | ((deps: GenerateDeps, inputs: GenerateInputs) => Promise<GenerateOutcome>), patch: Partial<GenerateActionDeps> = {}) {
  const panel = readyPanel();
  const session = { dispose: vi.fn() };
  const run = vi.fn(async (inputs: GenerateInputs, deps: GenerateDeps) => (typeof outcome === 'function' ? outcome(deps, inputs) : outcome));
  const enterGenerated = vi.fn<GenerateActionDeps['enterGenerated']>(() => true);
  const runLog = createRunLogStore();
  const makePreview = vi.fn(async (blob: Blob) => new Blob([`preview of ${blob.size}`]));
  const deps: GenerateActionDeps = {
    panel,
    run,
    runDeps: { store: 'store', now: () => new Date(5000) } as never,
    signal: new AbortController().signal,
    enterGenerated,
    isCurrentRun: () => true,
    log: runLog.getState(),
    makePreview,
    loadImageSizes: async () => ({ enhancerImageMaxPx: 1024, referenceImageMaxPx: null }),
    ...patch,
  };
  return { panel, session, run, enterGenerated, deps, runLog, makePreview };
}
const rows = (h: { runLog: ReturnType<typeof createRunLogStore> }) => h.runLog.getState().records;
const success = (session: unknown): GenerateOutcome => ({ ok: true, value: { set: SET, session: session as never, enhancedPrompt: 'enhanced', droppedAuxIds: [] } });

describe('runGenerateAction image sizes (R29)', () => {
  it('R29 the run\'s inputs carry the sizes read from the settings when the run starts', async () => {
    const h = setup(success({}), { loadImageSizes: async () => ({ enhancerImageMaxPx: 512, referenceImageMaxPx: 2048 }) });
    await runGenerateAction('p1', h.deps);
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ enhancerImageMaxPx: 512, referenceImageMaxPx: 2048 });
  });

  it('R29 Original (null) reaches the run as null', async () => {
    const h = setup(success({}));
    await runGenerateAction('p1', h.deps);
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ enhancerImageMaxPx: 1024, referenceImageMaxPx: null });
  });
});

describe('runGenerateAction: one run at a time (R19)', () => {
  it('R19 two quick Generate clicks start one run: the second finds the panel already running after the sizes were read', async () => {
    let release!: () => void;
    const hold = new Promise<void>((resolve) => { release = resolve; });
    const h = setup(async () => {
      await hold;
      return success({});
    });
    const first = runGenerateAction('p1', h.deps);
    const second = runGenerateAction('p1', h.deps);
    expect(await second).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(rows(h)).toHaveLength(1);
    release();
    await first;
    expect(h.enterGenerated).toHaveBeenCalledTimes(1);
  });
});

describe('runGenerateAction: the enhancer snapshot (R41)', () => {
  const snapshot: NonNullable<GenerateInputs['enhancerSnapshot']> = {
    key: { provider: 'gemini', modelId: 'gemini-3.8-flash', level: 'low', text: 'text', atlasSizePx: 2048, atlasRender: 'grey', tileBorder: true, overviewCameras: [] },
    atlasFingerprint: 'fp',
    enhancedPrompt: 'kept',
  };

  it('R41 the run gets the panel\'s snapshot in its inputs', async () => {
    const h = setup(success({}));
    h.panel.getState().setEnhancerSnapshot(snapshot);
    await runGenerateAction('p1', h.deps);
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ enhancerSnapshot: snapshot });
  });

  it('R41 a snapshot reported by the run is stored in the panel, also when the run fails afterwards', async () => {
    const h = setup(async (deps) => {
      deps.onEnhancerSnapshot(snapshot);
      return { ok: false, error: failed, step: 'generate', checkpoint: {} };
    });
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState().enhancerSnapshot).toBe(snapshot);
  });

  it('R41 a snapshot reported after the project was left is not stored', async () => {
    const h = setup(async (deps) => {
      deps.onEnhancerSnapshot(snapshot);
      return success({ dispose: vi.fn() });
    }, { isCurrentRun: () => false });
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState().enhancerSnapshot).toBeNull();
  });
});

describe('runGenerateAction (R19)', () => {
  it('R19 a refused action (the panel says Generate is disabled) touches nothing and runs nothing', async () => {
    const h = setup(success({}));
    h.panel.getState().setHasKey('gemini', false);
    const before = h.panel.getState();
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    expect(h.run).not.toHaveBeenCalled();
    expect(h.panel.getState()).toBe(before);
  });

  it('R19 success runs with the panel\'s inputs, enters the set, clears the run and keeps the fields', async () => {
    const session = { dispose: vi.fn() };
    const h = setup(success(session));
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(h.run.mock.calls[0]?.[0]).toMatchObject({ projectId: 'p1', prompt: 'a mossy stone' });
    expect(h.run.mock.calls[0]?.[1]).toMatchObject({ store: 'store', signal: h.deps.signal });
    expect(h.enterGenerated).toHaveBeenCalledWith(SET, session);
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: null, prompt: 'a mossy stone' });
    expect(h.panel.getState().references).toHaveLength(2);
    expect(session.dispose).not.toHaveBeenCalled();
  });

  it('R19 the run reports its steps to the panel while it goes', async () => {
    const seen: unknown[] = [];
    const h = setup(async (deps) => {
      deps.report('enhance', 0.5);
      const state = h.panel.getState();
      seen.push(state.status, state.step, state.fraction);
      return success({ dispose: vi.fn() });
    });
    await runGenerateAction('p1', h.deps);
    expect(seen).toEqual(['running', 'enhance', 0.5]);
  });

  it('R25 a row is made when the run starts, with the project, the model, the prompt as typed and the start time, and the run is its active run', async () => {
    let during: unknown;
    const h = setup(async () => {
      during = { ...rows(h)[0], activeId: h.runLog.getState().activeId };
      return success({ dispose: vi.fn() });
    });
    await runGenerateAction('p1', h.deps);
    expect(during).toMatchObject({ projectId: 'p1', outcome: 'running', prompt: 'a mossy stone', startedAt: 5000, id: rows(h)[0]?.id, activeId: rows(h)[0]?.id });
    expect((during as { modelLabel: string }).modelLabel.length).toBeGreaterThan(0);
  });

  it('R25 a refused action makes no row', async () => {
    const h = setup(success({}));
    h.panel.getState().setHasKey('gemini', false);
    await runGenerateAction('p1', h.deps);
    expect(rows(h)).toEqual([]);
  });

  it('R25 the atlas, the enhanced prompt and a smaller picture of the image go to the row as the run produces them', async () => {
    const atlas = new Blob(['atlas']);
    const returned = new Blob(['a large result']);
    const h = setup(async (deps) => {
      deps.onAtlasCaptured(atlas);
      deps.onEnhancedPrompt('enhanced text');
      deps.onImageReturned({ blob: returned, mimeType: 'image/png' });
      return success({ dispose: vi.fn() });
    });
    await runGenerateAction('p1', h.deps);
    expect(h.makePreview).toHaveBeenCalledWith(returned, 1024);
    expect(h.makePreview).toHaveBeenCalledWith(atlas, 2048);
    const imageCall = h.makePreview.mock.calls.findIndex(([blob]) => blob === returned);
    expect(rows(h)[0]?.imagePreview).toBe(await h.makePreview.mock.results[imageCall]?.value);
    expect(rows(h)[0]).toMatchObject({ enhancedPrompt: 'enhanced text', outcome: 'done', errorMessage: null });
    expect(rows(h)[0]?.atlas?.size).toBeGreaterThan(0);
  });

  it('R25 the row is done only after the previews are in, so an old preview cannot land after the end', async () => {
    let release: (blob: Blob) => void = () => undefined;
    const slow = new Promise<Blob>((resolve) => { release = resolve; });
    const h = setup(async (deps) => {
      deps.onImageReturned({ blob: new Blob(['big']), mimeType: 'image/png' });
      return success({ dispose: vi.fn() });
    }, { makePreview: () => slow });
    const finished = runGenerateAction('p1', h.deps);
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(rows(h)[0]?.outcome).toBe('running');
    release(new Blob(['small']));
    await finished;
    expect(rows(h)[0]).toMatchObject({ outcome: 'done' });
    expect(rows(h)[0]?.imagePreview).not.toBeNull();
  });

  it('R25 a failed run with provider details keeps them on the row', async () => {
    const withDetails: RunError = { category: 'moderation', retryable: false, message: 'Blocked.', details: 'policy 7' };
    const h = setup({ ok: false, error: withDetails, step: 'generate', checkpoint: {} });
    await runGenerateAction('p1', h.deps);
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed', errorMessage: 'Blocked.', errorDetails: 'policy 7' });
  });

  it('R25 an unexpected throw of the run ends the row as failed and shows the panel failure, without rejecting, so nothing stays running', async () => {
    const h = setup(async () => {
      throw new Error('the engine fell over');
    });
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed', errorMessage: 'the engine fell over' });
    expect(h.panel.getState().status).toBe('failed');
    expect(h.panel.getState().error?.message).toBe('the engine fell over');
  });

  it('R25 an unexpected throw after the project was left ends the row and writes nothing to the panel', async () => {
    const h = setup(async () => {
      throw new Error('late');
    }, { isCurrentRun: () => false });
    await runGenerateAction('p1', h.deps);
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed' });
    expect(h.panel.getState().status).toBe('running');
  });

  it('R25 a preview that never settles is waited for 5 s, then the row ends, and a preview that lands later is dropped', async () => {
    vi.useFakeTimers();
    try {
      let release: (blob: Blob) => void = () => undefined;
      const hanging = new Promise<Blob>((resolve) => { release = resolve; });
      const h = setup(async (deps) => {
        deps.onImageReturned({ blob: new Blob(['big']), mimeType: 'image/png' });
        return success({ dispose: vi.fn() });
      }, { makePreview: () => hanging });
      const finished = runGenerateAction('p1', h.deps);
      await vi.advanceTimersByTimeAsync(4999);
      expect(rows(h)[0]?.outcome).toBe('running');
      await vi.advanceTimersByTimeAsync(1);
      await finished;
      expect(rows(h)[0]).toMatchObject({ outcome: 'done', imagePreview: null });
      expect(h.enterGenerated).toHaveBeenCalledOnce();
      release(new Blob(['late']));
      await vi.advanceTimersByTimeAsync(0);
      expect(rows(h)[0]?.imagePreview).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('R25 a preview that fails leaves that part out and the run still ends normally', async () => {
    const h = setup(async (deps) => {
      deps.onImageReturned({ blob: new Blob(['undecodable']), mimeType: 'image/png' });
      return success({ dispose: vi.fn() });
    }, { makePreview: async () => Promise.reject(new Error('bad image')) });
    await runGenerateAction('p1', h.deps);
    expect(rows(h)[0]).toMatchObject({ outcome: 'done', imagePreview: null });
  });

  it('R10 R19 the atlas and the enhanced prompt are no longer written to the panel', async () => {
    const h = setup(async (deps) => {
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onEnhancedPrompt('enhanced text');
      return { ok: false, error: failed, step: 'generate', checkpoint: {} };
    });
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState()).not.toHaveProperty('atlasPreview');
    expect(h.panel.getState()).not.toHaveProperty('enhancedPrompt');
  });

  it('R25 a failed run ends its row as failed with the error message, keeping the parts it made', async () => {
    const h = setup(async (deps) => {
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onEnhancedPrompt('enhanced text');
      return { ok: false, error: failed, step: 'generate', checkpoint: {} };
    });
    await runGenerateAction('p1', h.deps);
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed', errorMessage: 'The provider failed.', enhancedPrompt: 'enhanced text', imagePreview: null });
  });

  it('R25 a cancelled run ends its row as cancelled, with no error message', async () => {
    const h = setup({ ok: false, error: aborted, step: 'enhance', checkpoint: {} });
    await runGenerateAction('p1', h.deps);
    expect(rows(h)[0]).toMatchObject({ outcome: 'cancelled', errorMessage: null });
  });

  it('R25 a run that finishes after the project was left still ends its own row', async () => {
    let current = true;
    const h = setup(async (deps) => {
      current = false;
      deps.onEnhancedPrompt('late but logged');
      return { ok: false, error: failed, step: 'generate', checkpoint: {} };
    }, { isCurrentRun: () => current });
    await runGenerateAction('p1', h.deps);
    expect(rows(h)[0]).toMatchObject({ outcome: 'failed', enhancedPrompt: 'late but logged' });
  });

  it('R25 Retry after its row was deleted makes a new row with the prompt the first attempt used, and feeds it the reused parts', async () => {
    const first = setup({ ok: false, error: failed, step: 'generate', checkpoint: { used: { prompt: 'first prompt', channel: 'albedo', atlasRender: 'grey', references: [], enhancerImageMaxPx: 1024, referenceImageMaxPx: null }, enhancedPrompt: 'enhanced' } });
    const kept = await runGenerateAction('p1', first.deps);
    first.runLog.getState().remove(kept!.logId);
    expect(rows(first)).toEqual([]);
    const retry = setup(async (deps) => {
      deps.onEnhancedPrompt('enhanced');
      return success({ dispose: vi.fn() });
    }, { resume: kept!, log: first.runLog.getState() });
    await runGenerateAction('p1', retry.deps);
    expect(rows(first)).toHaveLength(1);
    expect(rows(first)[0]).toMatchObject({ prompt: 'first prompt', enhancedPrompt: 'enhanced', outcome: 'done' });
    expect(rows(first)[0]?.id).not.toBe(kept!.logId);
  });

  it('R25 Retry continues the same row: running again with the parts kept, and the row is done at the end', async () => {
    const first = setup({ ok: false, error: failed, step: 'generate', checkpoint: { enhancedPrompt: 'enhanced' } });
    const kept = await runGenerateAction('p1', first.deps);
    expect(kept).not.toBeNull();
    const id = rows(first)[0]!.id;
    first.runLog.getState().setEnhancedPrompt(id, 'enhanced');
    let during: unknown;
    const retry = setup(async () => {
      during = rows(first)[0]?.outcome;
      return success({ dispose: vi.fn() });
    }, { resume: kept!, log: first.runLog.getState() });
    await runGenerateAction('p1', retry.deps);
    expect(during).toBe('running');
    expect(rows(first)).toHaveLength(1);
    expect(rows(first)[0]).toMatchObject({ id, outcome: 'done', errorMessage: null, enhancedPrompt: 'enhanced' });
  });

  it('R19 a set that is saved but cannot be opened gives a notice, no error and no Retry, and the session is not kept', async () => {
    const session = { dispose: vi.fn() };
    const h = setup(success(session));
    h.enterGenerated.mockReturnValue(false);
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    const state = h.panel.getState();
    expect(state.status).toBe('idle');
    expect(state.error).toBeNull();
    expect(state.notice).toMatch(/saved/i);
    expect(state.notice).toMatch(/Projections/);
  });

  const successDropping = (droppedAuxIds: string[]): GenerateOutcome => {
    const outcome = success({ dispose: vi.fn() });
    if (outcome.ok) outcome.value.droppedAuxIds = droppedAuxIds;
    return outcome;
  };

  it('R19 one dropped required view gives a notice naming one view, and the set still opens', async () => {
    const h = setup(successDropping(['aux-3']));
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    const state = h.panel.getState();
    expect(state.notice).toBe('1 requested view did not fit in the atlas and was left out. Try a larger atlas size.');
    expect(state.error).toBeNull();
    expect(h.enterGenerated).toHaveBeenCalledTimes(1);
  });

  it('R19 several dropped required views give a notice with their count', async () => {
    const h = setup(successDropping(['aux-3', 'aux-5', 'aux-8']));
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState().notice).toBe('3 requested views did not fit in the atlas and were left out. Try a larger atlas size.');
  });

  it('R19 no dropped views gives no notice', async () => {
    const h = setup(successDropping([]));
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState().notice).toBeNull();
  });

  it('R19 dropped views and a set that cannot be opened show both sentences, dropped views first', async () => {
    const h = setup(successDropping(['aux-3']));
    h.enterGenerated.mockReturnValue(false);
    await runGenerateAction('p1', h.deps);
    const notice = h.panel.getState().notice ?? '';
    expect(notice).toMatch(/^1 requested view did not fit/);
    expect(notice).toMatch(/Try a larger atlas size\. The set is saved\. Open it from the Projections tab\.$/);
  });

  it('R19 the notice is cleared when the next run starts', async () => {
    const h = setup(success({ dispose: vi.fn() }));
    h.panel.getState().setNotice('The set is saved.');
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState().notice).toBeNull();
  });

  it('R9 R19 a failed run shows the error and returns the checkpoint, with the id of its row, for Retry', async () => {
    const checkpoint: GenerateCheckpoint = { enhancedPrompt: 'enhanced' };
    const h = setup({ ok: false, error: failed, step: 'generate', checkpoint });
    const kept = await runGenerateAction('p1', h.deps);
    expect(kept?.checkpoint).toBe(checkpoint);
    expect(kept?.logId).toBe(rows(h)[0]?.id);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: failed });
    expect(h.enterGenerated).not.toHaveBeenCalled();
  });

  it('R9 R19 Retry passes the kept checkpoint to the run; the fields are the panel\'s now', async () => {
    const checkpoint: GenerateCheckpoint = { enhancedPrompt: 'enhanced' };
    const log = createRunLogStore();
    const logId = log.getState().begin({ projectId: 'p1', modelLabel: 'm', prompt: 'p', startedAt: 1 });
    const h = setup(success({ dispose: vi.fn() }), { resume: { checkpoint, logId }, log: log.getState() });
    h.panel.getState().setPrompt('edited after the failure');
    await runGenerateAction('p1', h.deps);
    expect(h.run.mock.calls[0]?.[0].resume).toBe(checkpoint);
  });

  it('R10 R19 a cancelled run clears the run, shows no error and keeps no checkpoint', async () => {
    const h = setup({ ok: false, error: aborted, step: 'enhance', checkpoint: { enhancedPrompt: 'x' } });
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: null });
    expect(h.enterGenerated).not.toHaveBeenCalled();
  });

  it('R19 a run that finishes after the project was left writes nothing to the panel and gives the session back', async () => {
    let current = true;
    const session = { dispose: vi.fn() };
    const h = setup(async () => {
      current = false;
      return success(session);
    }, { isCurrentRun: () => current });
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    expect(h.enterGenerated).not.toHaveBeenCalled();
    expect(session.dispose).toHaveBeenCalledTimes(1);
    expect(h.panel.getState().status).toBe('running');
    expect(h.panel.getState().notice).toBeNull();
  });

  it('R19 a failure that arrives after the project was left writes no error', async () => {
    let current = true;
    const h = setup(async () => {
      current = false;
      return { ok: false, error: failed, step: 'generate', checkpoint: {} };
    }, { isCurrentRun: () => current });
    expect(await runGenerateAction('p1', h.deps)).toBeNull();
    expect(h.panel.getState().error).toBeNull();
    expect(h.panel.getState().status).toBe('running');
  });
});

describe('buildGenerateInputs: the atlas render (R37)', () => {
  it('R37 carries the panel\'s atlas render into the inputs of the run', () => {
    const panel = readyPanel();
    expect(buildInputsWithSizes('p1', panel.getState(), { enhancerImageMaxPx: 1024, referenceImageMaxPx: null })).toMatchObject({ atlasRender: 'grey' });
    panel.getState().setAtlasRender('viewport');
    expect(buildInputsWithSizes('p1', panel.getState(), { enhancerImageMaxPx: 1024, referenceImageMaxPx: null })).toMatchObject({ atlasRender: 'viewport' });
  });
});

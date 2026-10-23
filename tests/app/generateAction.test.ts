import { describe, expect, it, vi } from 'vitest';
import { buildGenerateInputs } from '../../src/app/buildGenerateInputs';
import { runGenerateAction, type GenerateActionDeps } from '../../src/app/generateAction';
import type { GenerateCheckpoint, GenerateDeps, GenerateInputs, GenerateOutcome } from '../../src/app/generateFlow';
import { createGenerateStore, KNOWN_MODELS } from '../../src/generation';
import type { ReferenceImage, RunError } from '../../src/generation';

const image = (id: string): ReferenceImage => ({ id, name: `${id}.png`, width: 4, height: 4, blob: new Blob([id]) });

function readyPanel() {
  const panel = createGenerateStore();
  const s = panel.getState();
  s.setMaxTextureSize(8192);
  s.setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: [] });
  s.setSceneState({ hasModel: true, hasUvs: true });
  s.setHasKey('gemini', true);
  s.selectModel('gemini', 'gemini-nano-banana-2.1');
  s.setPrompt('a mossy stone');
  s.addReferences([image('r1'), image('r2')]);
  return panel;
}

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
    expect(buildGenerateInputs('p1', panel.getState())?.enhancerLevel).toBe('low'); // fallback: the first verified vision-text model of Gemini, gemini-3.8-flash
    panel.getState().setCatalog({ gemini: KNOWN_MODELS.filter((model) => model.provider === 'gemini'), openai: KNOWN_MODELS.filter((model) => model.provider === 'openai') });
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
    panel.getState().setCatalog({ gemini: [], openai: [] });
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
  const deps: GenerateActionDeps = {
    panel,
    run,
    runDeps: { store: 'store' } as never,
    signal: new AbortController().signal,
    enterGenerated,
    isCurrentRun: () => true,
    ...patch,
  };
  return { panel, session, run, enterGenerated, deps };
}
const success = (session: unknown): GenerateOutcome => ({ ok: true, value: { set: SET, session: session as never, enhancedPrompt: 'enhanced', droppedAuxIds: [] } });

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

  it('R19 the run reports its steps and the enhanced prompt to the panel while it goes', async () => {
    const seen: unknown[] = [];
    const h = setup(async (deps) => {
      deps.report('enhance', 0.5);
      deps.onEnhancedPrompt('enhanced text');
      const state = h.panel.getState();
      seen.push(state.status, state.step, state.fraction, state.enhancedPrompt);
      return success({ dispose: vi.fn() });
    });
    await runGenerateAction('p1', h.deps);
    expect(seen).toEqual(['running', 'enhance', 0.5, 'enhanced text']);
  });

  it('R10 R19 the atlas is shown while the run goes and gone when it ends, however it ends', async () => {
    const atlas = new Blob(['atlas']);
    const seen: unknown[] = [];
    const h = setup(async (deps) => {
      deps.onAtlasCaptured(atlas);
      seen.push(h.panel.getState().atlasPreview);
      return { ok: false, error: failed, step: 'generate', checkpoint: {} };
    });
    await runGenerateAction('p1', h.deps);
    expect(seen).toEqual([atlas]);
    expect(h.panel.getState().atlasPreview).toBeNull(); // a failed run keeps nothing docked
    const ok = setup(async (deps) => {
      deps.onAtlasCaptured(atlas);
      return success({ dispose: vi.fn() });
    });
    await runGenerateAction('p1', ok.deps);
    expect(ok.panel.getState().atlasPreview).toBeNull();
  });

  it('R10 R19 an atlas that arrives after the project was left is not shown', async () => {
    let current = true;
    const h = setup(async (deps) => {
      current = false;
      deps.onAtlasCaptured(new Blob(['late']));
      return { ok: false, error: aborted, step: 'capture', checkpoint: {} };
    }, { isCurrentRun: () => current });
    await runGenerateAction('p1', h.deps);
    expect(h.panel.getState().atlasPreview).toBeNull();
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

  it('R9 R19 a failed run shows the error and returns the checkpoint for Retry', async () => {
    const checkpoint: GenerateCheckpoint = { enhancedPrompt: 'enhanced' };
    const h = setup({ ok: false, error: failed, step: 'generate', checkpoint });
    expect(await runGenerateAction('p1', h.deps)).toBe(checkpoint);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: failed });
    expect(h.enterGenerated).not.toHaveBeenCalled();
  });

  it('R9 R19 Retry passes the kept checkpoint to the run; the fields are the panel\'s now', async () => {
    const resume: GenerateCheckpoint = { enhancedPrompt: 'enhanced' };
    const h = setup(success({ dispose: vi.fn() }), { resume });
    h.panel.getState().setPrompt('edited after the failure');
    await runGenerateAction('p1', h.deps);
    expect(h.run.mock.calls[0]?.[0].resume).toBe(resume);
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

import { describe, expect, it, vi } from 'vitest';
import { runMaskAction, type MaskActionDeps } from '../../../src/app/generate/runMaskAction';
import type { MaskOutcome, MaskRunDeps, MaskRunInputs } from '../../../src/app/generate/runMaskGenerate';
import { findKnownModel } from '../../../src/generation/catalog/knownModels';
import { createGenerateStore } from '../../../src/generation/generateStore';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { MATERIALS } from './maskRunFakes';

const known = (provider: 'gemini' | 'openai', id: string) => findKnownModel(provider, id)!;
const SET = { id: 'set-1', kind: 'mask' } as never;
const SESSION = { dispose: vi.fn() } as never;
const success = (): MaskOutcome => ({ ok: true, value: { set: SET, session: SESSION } });
const failed = (patch: { category?: 'engine' | 'aborted' | 'rate-limit'; message?: string } = {}): MaskOutcome => ({ ok: false, error: { category: patch.category ?? 'engine', retryable: true, message: patch.message ?? 'boom' }, step: 'generate', checkpoint: { components: [{ name: 'a', description: 'b', location: 'c' }] } });

function setup(outcome: MaskOutcome | ((deps: MaskRunDeps, inputs: MaskRunInputs) => Promise<MaskOutcome>), extra: Partial<MaskActionDeps> = {}, prepare: (panel: ReturnType<typeof createGenerateStore>) => void = () => undefined) {
  const panel = createGenerateStore();
  panel.getState().setMaxTextureSize(8192);
  panel.getState().setCatalog({ gemini: [known('gemini', 'gemini-nano-banana-2.1'), known('gemini', 'gemini-3.8-flash')], openai: [], openrouter: [] });
  panel.getState().setHasKey('gemini', true);
  panel.getState().selectModel('gemini', 'gemini-nano-banana-2.1');
  panel.getState().setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  panel.getState().setChannel('metal-rough');
  panel.getState().setPrompt('a worn chest');
  prepare(panel);
  const log = createRunLogStore();
  const seen: MaskRunInputs[] = [];
  const run = vi.fn(async (inputs: MaskRunInputs, deps: MaskRunDeps) => {
    seen.push(inputs);
    return typeof outcome === 'function' ? outcome(deps, inputs) : outcome;
  });
  const enterGenerated = vi.fn(() => true);
  const deps: MaskActionDeps = {
    panel,
    run,
    runDeps: {} as MaskActionDeps['runDeps'],
    materials: MATERIALS,
    signal: new AbortController().signal,
    enterGenerated,
    isCurrentRun: () => true,
    log: log.getState(),
    makePreview: async (blob) => new Blob([`preview-of-${await blob.text()}`]),
    loadImageSizes: async () => ({ enhancerImageMaxPx: 768, referenceImageMaxPx: null }),
    now: () => 1_000,
    ...extra,
  };
  return { panel, log, run, seen, deps, enterGenerated };
}

describe('runMaskAction (mask-generation R1, R2, R11, R13)', () => {
  it('mask-generation R2 runs with the panel\'s model, resolution, quality, atlas size, the typed description and the automatic describe model', async () => {
    const h = setup(success());
    await runMaskAction('p1', h.deps);
    expect(h.seen[0]).toMatchObject({
      projectId: 'p1',
      prompt: 'a worn chest',
      provider: 'gemini',
      modelId: 'gemini-nano-banana-2.1',
      resolutionKey: '1K',
      enhancerImageMaxPx: 768,
      describe: { provider: 'gemini', modelId: 'gemini-3.8-flash' },
      materials: MATERIALS,
    });
    expect(h.seen[0]!.atlasSizePx).toBeGreaterThan(0);
  });

  it('mask-mode R25 the Replace current masks switch reaches the run as replaceCurrent, and off sends nothing', async () => {
    const on = setup(success(), {}, (panel) => panel.getState().setReplaceCurrentMasks(true));
    await runMaskAction('p1', on.deps);
    expect(on.seen[0]!.replaceCurrent).toBe(true);
    const off = setup(success());
    await runMaskAction('p1', off.deps);
    expect('replaceCurrent' in off.seen[0]!).toBe(false);
  });

  it('mask-generation R2 a saved tile border and the albedo atlas render play no part in the inputs', async () => {
    const h = setup(success(), {}, (panel) => panel.getState().setTileBorder(true));
    await runMaskAction('p1', h.deps);
    expect('tileBorder' in h.seen[0]!).toBe(false);
    expect(h.panel.getState().tileBorder).toBe(true);
  });

  it('mask-generation R11 a finished run clears the panel, ends the row as done and enters the set', async () => {
    const h = setup(success());
    const retry = await runMaskAction('p1', h.deps);
    expect(retry).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null });
    expect(h.log.getState().records[0]!.outcome).toBe('done');
    expect(h.enterGenerated).toHaveBeenCalledWith(SET, SESSION);
  });

  it('mask-generation R11 a refused entry keeps the set and says so', async () => {
    const h = setup(success(), { enterGenerated: vi.fn(() => false) });
    await runMaskAction('p1', h.deps);
    expect(h.panel.getState().notice).toBe('The set is saved. Open it from the Projections tab.');
  });

  it('mask-generation R11 a failed run shows its error, ends the row as failed and returns what Retry needs', async () => {
    const h = setup(failed({ message: 'The describe model did not return a usable list of components.' }));
    const retry = await runMaskAction('p1', h.deps);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: { message: 'The describe model did not return a usable list of components.' } });
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'failed', errorMessage: 'The describe model did not return a usable list of components.' });
    expect(retry?.checkpoint.components).toHaveLength(1);
    expect(retry?.logId).toBe(h.log.getState().records[0]!.id);
  });

  it('mask-generation R11 Retry passes the checkpoint back and continues the same log row', async () => {
    const h = setup(failed());
    const retry = await runMaskAction('p1', h.deps);
    const again = setup(success(), { log: h.log.getState(), ...(retry === null ? {} : { resume: retry }) });
    await runMaskAction('p1', { ...again.deps, panel: h.panel });
    expect(h.log.getState().records).toHaveLength(1);
    expect(h.log.getState().records[0]!.outcome).toBe('done');
    expect(again.seen[0]!.resume).toBe(retry!.checkpoint);
  });

  it('mask-generation R11 a cancelled run clears the panel with no error and logs a cancelled row', async () => {
    const h = setup(failed({ category: 'aborted', message: 'Cancelled.' }));
    const retry = await runMaskAction('p1', h.deps);
    expect(retry).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null });
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'cancelled', errorMessage: null });
  });

  it('mask-generation R13 the row is a mask row: the sheet, the components with their colours, the atlas and the image are kept as they are made', async () => {
    const h = setup(async (deps) => {
      deps.report('capture', 0.5);
      deps.onSheetCaptured(new Blob(['sheet']));
      deps.onComponents([{ name: 'Wood', description: 'oak', location: 'front', hex: '#FF0000' }]);
      deps.onAtlasCaptured(new Blob(['atlas']));
      deps.onImageReturned({ blob: new Blob(['image']), mimeType: 'image/png' });
      return success();
    });
    await runMaskAction('p1', h.deps);
    const row = h.log.getState().records[0]!;
    expect(await row.masks!.sheet!.text()).toBe('preview-of-sheet');
    expect(row.masks!.components).toEqual([{ name: 'Wood', description: 'oak', location: 'front', hex: '#FF0000' }]);
    expect(await row.atlas!.text()).toBe('preview-of-atlas');
    expect(await row.imagePreview!.text()).toBe('preview-of-image');
    expect(row.prompt).toBe('a worn chest');
    expect(row.enhancedPrompt).toBeNull();
  });

  it('mask-generation R3 the steps the run reports reach the panel', async () => {
    const h = setup(async (deps) => {
      deps.report('describe', 0.3);
      expect(h.panel.getState()).toMatchObject({ status: 'running', step: 'describe', fraction: 0.3 });
      return success();
    });
    await runMaskAction('p1', h.deps);
  });

  it('mask-generation R1 does nothing when the button would be disabled (no describe model) or another channel is chosen', async () => {
    const noDescribe = setup(success(), {}, (panel) => panel.getState().setCatalog({ gemini: [known('gemini', 'gemini-nano-banana-2.1')], openai: [], openrouter: [] }));
    await runMaskAction('p1', noDescribe.deps);
    expect(noDescribe.run).not.toHaveBeenCalled();
    const albedo = setup(success(), {}, (panel) => panel.getState().setChannel('albedo'));
    await runMaskAction('p1', albedo.deps);
    expect(albedo.run).not.toHaveBeenCalled();
  });

  it('mask-generation R11 a run from a project that was left writes nothing to the panel and disposes the session it made', async () => {
    const dispose = vi.fn();
    const h = setup({ ok: true, value: { set: SET, session: { dispose } as never } }, { isCurrentRun: () => false });
    await runMaskAction('p1', h.deps);
    expect(dispose).toHaveBeenCalledTimes(1);
    expect(h.enterGenerated).not.toHaveBeenCalled();
  });

  it('mask-generation R11 a run that throws ends the row as failed and shows the failure, without rejecting', async () => {
    const h = setup(async () => {
      throw new Error('unexpected');
    });
    await expect(runMaskAction('p1', h.deps)).resolves.toBeNull();
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'failed', errorMessage: 'unexpected' });
    expect(h.panel.getState().status).toBe('failed');
  });
});

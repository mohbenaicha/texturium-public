import { describe, expect, it, vi } from 'vitest';
import { runMaskCustomAction, type MaskCustomActionDeps } from '../../../src/app/generate/runMaskCustomAction';
import type { MaskCustomDeps, MaskCustomInputs, MaskCustomOutcome } from '../../../src/app/generate/runMaskCustomGenerate';
import { findKnownModel } from '../../../src/generation/catalog/knownModels';
import { createGenerateStore } from '../../../src/generation/generateStore';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { MATERIALS } from './maskRunFakes';

const known = (provider: 'gemini' | 'openai', id: string) => findKnownModel(provider, id)!;
const settings = { provider: 'gemini' as const, modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K' as const, quality: null };
const PLAN = { sheets: [{ cameras: [0, 1], settings }, { cameras: [2], settings }], aux: { settings } };
const SET = { id: 'set-1', kind: 'mask' } as never;
const SESSION = { dispose: vi.fn() } as never;
const success = (): MaskCustomOutcome => ({ ok: true, value: { set: SET, session: SESSION } });
const failed = (category: 'engine' | 'aborted' = 'engine'): MaskCustomOutcome => ({ ok: false, error: { category, retryable: true, message: 'boom' }, step: 'generate', failedSheets: [1], checkpoint: { sheets: [{}, {}] } });

function setup(outcome: MaskCustomOutcome | ((deps: MaskCustomDeps, inputs: MaskCustomInputs) => Promise<MaskCustomOutcome>), extra: Partial<MaskCustomActionDeps> = {}, prepare: (panel: ReturnType<typeof createGenerateStore>) => void = (panel) => panel.getState().confirmCustomPlan(PLAN)) {
  const panel = createGenerateStore();
  panel.getState().setMaxTextureSize(8192);
  panel.getState().setCatalog({ gemini: [known('gemini', 'gemini-nano-banana-2.1'), known('gemini', 'gemini-3.8-flash')], openai: [], openrouter: [] });
  panel.getState().setHasKey('gemini', true);
  panel.getState().selectModel('gemini', 'gemini-nano-banana-2.1');
  panel.getState().setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  panel.getState().setChannel('metal-rough');
  panel.getState().setMode('custom');
  panel.getState().setPrompt('a worn chest');
  prepare(panel);
  const log = createRunLogStore();
  const seen: MaskCustomInputs[] = [];
  const run = vi.fn(async (inputs: MaskCustomInputs, deps: MaskCustomDeps) => {
    seen.push(inputs);
    return typeof outcome === 'function' ? outcome(deps, inputs) : outcome;
  });
  const enterGenerated = vi.fn(() => true);
  const deps: MaskCustomActionDeps = {
    panel,
    run,
    runDeps: {} as MaskCustomActionDeps['runDeps'],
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

describe('runMaskCustomAction (mask-generation R17-R22)', () => {
  it('mask-generation R21 runs with the panel\'s plan, description, the automatic describe model and the enhancer image size; a finished run enters the set', async () => {
    const h = setup(success());
    const retry = await runMaskCustomAction('p1', h.deps);
    expect(h.seen[0]).toMatchObject({ projectId: 'p1', prompt: 'a worn chest', plan: PLAN, describe: { provider: 'gemini', modelId: 'gemini-3.8-flash' }, enhancerImageMaxPx: 768, materials: MATERIALS });
    expect(retry).toBeNull();
    expect(h.enterGenerated).toHaveBeenCalledWith(SET, SESSION);
    expect(h.panel.getState().status).toBe('idle');
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'done', modelLabel: 'Custom (2 images)', prompt: 'a worn chest', masks: { sheet: null, components: [] } });
  });

  it('mask-generation R18 starts nothing in Standard, and nothing without a confirmed plan', async () => {
    const standard = setup(success(), {}, (panel) => { panel.getState().confirmCustomPlan(PLAN); panel.getState().setMode('standard'); });
    await runMaskCustomAction('p1', standard.deps);
    expect(standard.run).not.toHaveBeenCalled();
    const noPlan = setup(success(), {}, () => undefined);
    await runMaskCustomAction('p1', noPlan.deps);
    expect(noPlan.run).not.toHaveBeenCalled();
  });

  const imageOf = { image: {}, captured: {} } as never;
  const failedWithImage = (): Extract<MaskCustomOutcome, { ok: false }> => ({
    ok: false, error: { category: 'engine', retryable: true, message: 'boom' }, step: 'generate', failedSheets: [1],
    checkpoint: { sheets: [imageOf, {}], components: [], describedBy: { provider: 'gemini', modelId: 'gemini-3.8-flash' }, used: { plan: PLAN, prompt: 'a worn chest', enhancerImageMaxPx: 768 } },
  });

  it('mask-generation R22 a failed run with at least one validated image puts the failed sheets in the panel, for Keep without', async () => {
    const h = setup(failedWithImage());
    const retry = await runMaskCustomAction('p1', h.deps);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', failedSheets: [1] });
    expect(retry).toMatchObject({ checkpoint: { sheets: [imageOf, {}] } });
  });

  it('mask-generation R22 Keep without asks the run to keep the validated sheets, on the failed run\'s plan and describe model, though keys, describe model and plan are gone', async () => {
    const first = failedWithImage();
    const h = setup(success());
    h.panel.getState().setHasKey('gemini', false);
    h.panel.getState().confirmCustomPlan({ sheets: [], aux: null });
    const resume = { checkpoint: first.checkpoint, logId: 'row-1' };
    expect(await runMaskCustomAction('p1', { ...h.deps, resume, keepWithout: true })).toBeNull();
    expect(h.run).toHaveBeenCalledTimes(1);
    expect(h.seen[0]).toMatchObject({ keepWithout: true, plan: PLAN, describe: { provider: 'gemini', modelId: 'gemini-3.8-flash' }, resume: first.checkpoint });
    expect(h.panel.getState().notice).toBeNull();
    expect(h.enterGenerated).toHaveBeenCalledTimes(1);
  });

  it('mask-generation R22 Keep without needs Custom mode and the failed run\'s checkpoint: outside Custom, or with none, it does nothing and says why', async () => {
    const resume = { checkpoint: failedWithImage().checkpoint, logId: 'row-1' };
    const standard = setup(success());
    standard.panel.getState().setMode('standard');
    expect(await runMaskCustomAction('p1', { ...standard.deps, resume, keepWithout: true })).toBe(resume);
    expect(standard.run).not.toHaveBeenCalled();
    expect(standard.panel.getState().notice).not.toBeNull();

    const bare = setup(success());
    expect(await runMaskCustomAction('p1', { ...bare.deps, keepWithout: true })).toBeNull();
    expect(bare.run).not.toHaveBeenCalled();
  });

  it('mask-generation R22 Keep without on a checkpoint that lost its describing model or plan runs nothing, says why and keeps the checkpoint for Retry', async () => {
    const h = setup(success());
    const checkpoint = { ...failedWithImage().checkpoint };
    delete checkpoint.describedBy;
    const resume = { checkpoint, logId: 'row-1' };
    expect(await runMaskCustomAction('p1', { ...h.deps, resume, keepWithout: true })).toBe(resume);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.panel.getState().notice).toBe('The failed run cannot be kept: its description is missing.');
  });

  it('mask-generation R22 a failed run with no validated image leaves failedSheets empty, and returns the checkpoint and the row for Retry', async () => {
    const h = setup(failed());
    const retry = await runMaskCustomAction('p1', h.deps);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', failedSheets: [] });
    expect(retry).toMatchObject({ checkpoint: { sheets: [{}, {}] } });
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'failed' });
  });

  it('mask-generation R22 Retry continues the same row with the checkpoint', async () => {
    const first = setup(failed());
    const retry = (await runMaskCustomAction('p1', first.deps))!;
    const again = setup(success(), { resume: retry, log: first.log.getState() });
    await runMaskCustomAction('p1', again.deps);
    expect(again.seen[0]!.resume).toBe(retry.checkpoint);
    expect(first.log.getState().records).toHaveLength(1);
    expect(first.log.getState().records[0]!.outcome).toBe('done');
  });

  it('mask-generation R22 Cancel clears the panel and ends the row as cancelled', async () => {
    const h = setup(failed('aborted'));
    const retry = await runMaskCustomAction('p1', h.deps);
    expect(retry).toBeNull();
    expect(h.panel.getState().status).toBe('idle');
    expect(h.log.getState().records[0]!.outcome).toBe('cancelled');
  });

  it('mask-generation R22 the row keeps the labelled sheet, the components and, per image, the snapshot and the returned image', async () => {
    const h = setup(async (deps) => {
      deps.onLabelledSheet(new Blob(['labelled']));
      deps.onComponents([{ name: 'Wood', description: 'oak', location: 'front', hex: '#FF0000' }]);
      deps.onSheetCaptured(1, new Blob(['snap-1']));
      deps.onSheetReturned(1, { blob: new Blob(['img-1']), mimeType: 'image/png' });
      return success();
    });
    await runMaskCustomAction('p1', h.deps);
    const row = h.log.getState().records[0]!;
    expect(row.masks?.components).toEqual([{ name: 'Wood', description: 'oak', location: 'front', hex: '#FF0000' }]);
    expect(await row.masks!.sheet!.text()).toBe('preview-of-labelled');
    const second = row.sheets.find((sheet) => sheet.index === 1)!;
    expect(second.label).toBe('Back');
    expect(await second.snapshot!.text()).toBe('preview-of-snap-1');
    expect(await second.image!.text()).toBe('preview-of-img-1');
  });

  it('custom-cameras R21 the run log captions each image with the camera labels', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const plan = { sheets: [{ cameras: [0, 1], settings }], aux: null, userCameras: [camera, camera] };
    const h = setup(
      async (deps) => {
        deps.onSheetCaptured(0, new Blob(['snap-0']));
        return success();
      },
      {},
      (panel) => panel.getState().confirmCustomPlan(plan),
    );
    await runMaskCustomAction('p1', h.deps);
    expect(h.log.getState().records[0]!.sheets[0]!.label).toBe('Camera 1, Camera 2');
  });
});

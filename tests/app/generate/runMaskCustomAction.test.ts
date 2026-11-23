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

  it('mask-generation R22 a failed run shows the error with no Keep without, and returns the checkpoint and the row for Retry', async () => {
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
});

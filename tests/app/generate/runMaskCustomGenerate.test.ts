import { describe, expect, it } from 'vitest';
import { runMaskCustomGenerate } from '../../../src/app/generate/runMaskCustomGenerate';
import { buildMaskDecomposition } from '../../../src/generation/masks/maskPrompts';
import { MASK_ATLAS_BACKGROUND } from '../../../src/projection/engine';
import { GEMINI, OPENAI, planOf } from './customRunFakes';
import { makeMaskCustomRun } from './maskCustomFakes';

const SHEET_A = 'core:core-0';
const SHEET_B = 'core:core-1,core-3';
const SHEET_C = 'core:core-4,core-5';
const plan = () => planOf([[0], [1, 3], [4, 5]], null); // camera 2 stays unassigned
const planWithAux = () => planOf([[0], [1, 3], [4, 5]], OPENAI);

const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
};

describe('runMaskCustomGenerate: capture (mask-generation R19, R20)', () => {
  it('mask-generation R19 every sheet is drawn unlit from the albedo on 0x808080 with no tile border', async () => {
    const { deps, calls, inputs } = makeMaskCustomRun();
    await runMaskCustomGenerate(inputs(plan()), deps);
    expect(calls.captures.map((capture) => capture.label)).toEqual([SHEET_A, SHEET_B, SHEET_C]);
    for (const capture of calls.captures) {
      expect(capture.options?.albedo).toBeDefined();
      expect(capture.options?.background).toBe(MASK_ATLAS_BACKGROUND);
      expect(capture.options?.tileBorder).toBe(false);
    }
    expect(calls.captured).toEqual([0, 1, 2]);
  });

  it('mask-generation R19 the labelled sheet is taken from all six core cameras whatever the plan assigns, at the enhancer image size, and the describe model sees it', async () => {
    const { deps, inputs, mask, labelled } = makeMaskCustomRun();
    await runMaskCustomGenerate(inputs(plan()), deps);
    const call = (deps.engine.captureLabelledSheet as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]!;
    expect((call[3] as unknown[]).length).toBe(6);
    expect(call[5]).toEqual({ maxSidePx: 1024 });
    expect(labelled).toHaveLength(1);
    expect(await mask.describeCalls[0]!.request.image.text()).toBe('sheet-bytes');
  });

  it('mask-generation R20 no auxiliary views are asked for and no auxiliary image is made even when the stored plan has an aux sheet', async () => {
    const { deps, calls, inputs } = makeMaskCustomRun();
    const outcome = await runMaskCustomGenerate(inputs(planWithAux()), deps);
    expect(calls.chooseOptions[0]).toMatchObject({ stopRule: 'count', count: 0, maxAux: 0, enabledCores: [0, 1, 3, 4, 5] });
    expect(calls.captures.filter((capture) => capture.label.startsWith('aux:'))).toHaveLength(0);
    expect(calls.requests).toHaveLength(3);
    expect(outcome.ok).toBe(true);
  });
});

describe('runMaskCustomGenerate: the image calls (mask-generation R21)', () => {
  it('mask-generation R21 describe is called once; the steps run unlock, package, capture, describe, then the images', async () => {
    const { deps, calls, inputs, mask } = makeMaskCustomRun();
    await runMaskCustomGenerate(inputs(plan()), deps);
    expect(mask.describeCalls).toHaveLength(1);
    expect(mask.raw.ensureMasksPackage).toHaveBeenCalledTimes(1);
    const steps = calls.reported.map(([step]) => step).filter((step, index, all) => all.indexOf(step) === index);
    expect(steps).toEqual(['capture', 'describe', 'generate', 'validate']);
  });

  it('mask-generation R21 one call per sheet, all started before any answers, each with the snapshot as image 1, no reference, the same decomposition prompt and its own model', async () => {
    const hold = deferred();
    const { deps, calls, inputs } = makeMaskCustomRun({ gate: () => hold.promise });
    const run = runMaskCustomGenerate(inputs({ sheets: [{ cameras: [0], settings: OPENAI }, { cameras: [1, 3], settings: GEMINI }, { cameras: [4, 5], settings: OPENAI }], aux: null }), deps);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.requests.map((entry) => entry.label).sort()).toEqual([SHEET_A, SHEET_B, SHEET_C].sort()); // all three are in flight before the first is released
    hold.release();
    await run;
    const prompts = new Set(calls.requests.map((entry) => entry.request.prompt));
    expect(prompts.size).toBe(1);
    expect([...prompts][0]).toBe(buildMaskDecomposition([
      { name: 'Wood', description: 'oak planks', location: 'front: base' },
      { name: 'Steel', description: 'brushed steel band', location: 'top: rim' },
    ]));
    for (const { request } of calls.requests) expect(request.references).toEqual([]);
    expect(calls.requests.find((entry) => entry.label === SHEET_B)!.request.model).toBe(GEMINI.modelId);
    expect(calls.requests.find((entry) => entry.label === SHEET_A)!.request.model).toBe(OPENAI.modelId);
  });

  it('mask-generation R21 a wrong aspect names the image', async () => {
    const { deps, inputs } = makeMaskCustomRun({ failValidationOf: [SHEET_B] });
    const outcome = await runMaskCustomGenerate(inputs(plan()), deps);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.message).toMatch(/^Image 2 \(.*\): /);
    expect(outcome.failedSheets).toEqual([1]);
  });
});

describe('runMaskCustomGenerate: the set, Retry and Cancel (mask-generation R22)', () => {
  it('mask-generation R22 saves a mask set with one image per sheet in plan order, the plan, no aux camera, and opens it with the underlay', async () => {
    const { deps, calls, inputs, mask, session } = makeMaskCustomRun();
    const saved: Record<string, unknown>[] = [];
    const store = { ...deps.store, saveSet: async (_project: string, record: never) => { saved.push(record); calls.log.push('record'); return { ok: true as const, value: undefined }; } };
    const outcome = await runMaskCustomGenerate(inputs(plan()), { ...deps, store });
    expect(outcome).toMatchObject({ ok: true, value: { session } });
    const set = saved[0] as { kind: string; images: unknown[]; sheetRequests: unknown[]; cameras: { imageIndex: number | null }[]; maskPlan: { components: unknown[]; albedoPictureId: string }; prompt: string; selection: { auxCameraIds: string[] } };
    expect(set.kind).toBe('mask');
    expect(set.prompt).toBe('a worn chest');
    expect(set).not.toHaveProperty('enhancedPrompt');
    expect(set.images).toHaveLength(3);
    expect(set.sheetRequests).toHaveLength(3);
    expect(set.maskPlan.components).toHaveLength(2);
    expect(set.maskPlan.albedoPictureId).toBe('albedo-1');
    expect(set.selection.auxCameraIds).toEqual([]);
    expect(set.cameras).toHaveLength(6);
    expect(set.cameras.filter((camera) => camera.imageIndex === null)).toHaveLength(1); // the unassigned camera
    const args = (deps.engine.createSession as unknown as { mock: { calls: unknown[][] } }).mock.calls[0]!;
    expect((args[2] as { palette: unknown[] }).palette).toHaveLength(2);
    expect(args[6]).toHaveProperty('underlay');
    expect(mask.describeCalls).toHaveLength(1);
  });

  it('mask-generation R22 a failed sheet saves nothing; Retry asks again only for that sheet and neither describes nor captures again', async () => {
    const first = makeMaskCustomRun({ failGenerationOf: [SHEET_B] });
    const failed = await runMaskCustomGenerate(first.inputs(plan()), first.deps);
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    expect(first.calls.log).not.toContain('record');
    expect(failed.failedSheets).toEqual([1]);
    expect(failed.checkpoint.components).toHaveLength(2);

    const again = makeMaskCustomRun();
    const retried = await runMaskCustomGenerate(again.inputs(plan(), { resume: failed.checkpoint }), again.deps);
    expect(retried.ok).toBe(true);
    expect(again.mask.describeCalls).toHaveLength(0);
    expect(again.calls.requests.map((entry) => entry.label)).toEqual([SHEET_B]);
    expect(again.calls.captures.filter((capture) => capture.options?.albedo !== undefined)).toHaveLength(0);
  });

  it('mask-generation R22 Retry runs with the plan and prompt the failed run used, not the panel\'s later edits', async () => {
    const first = makeMaskCustomRun({ failGenerationOf: [SHEET_B] });
    const failed = await runMaskCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const again = makeMaskCustomRun();
    await runMaskCustomGenerate(again.inputs(planOf([[0, 1, 2, 3, 4, 5]], null), { prompt: 'changed', resume: failed.checkpoint }), again.deps);
    expect(again.calls.requests).toHaveLength(1);
  });

  it('mask-generation R22 Cancel before the images saves nothing and asks no model', async () => {
    const { deps, calls, inputs } = makeMaskCustomRun();
    calls.abort!.abort();
    const outcome = await runMaskCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(calls.requests).toHaveLength(0);
    expect(calls.log).not.toContain('record');
  });
});

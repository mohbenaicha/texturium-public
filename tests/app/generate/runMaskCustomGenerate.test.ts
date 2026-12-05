import { describe, expect, it, type Mock } from 'vitest';
import { runMaskCustomGenerate } from '../../../src/app/generate/runMaskCustomGenerate';
import { buildMaskDecomposition, buildMaskDescribeText } from '../../../src/generation/masks/maskPrompts';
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
      expect(capture.options?.style?.kind).toBe('albedo');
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

  it('custom-cameras R22 the labelled sheet of a plan with user cameras shows the canonical six, while the images are drawn from the user cameras', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const { deps, calls, inputs } = makeMaskCustomRun();
    const choose = deps.engine.chooseCameras as unknown as Mock<(...args: unknown[]) => { value: { cameras: { id: string }[] } }>;
    const canonical = choose.getMockImplementation()!;
    choose.mockImplementation((...args) => {
      const chosen = canonical(...args);
      if (!(args[2] as { coreViews?: unknown }).coreViews) return chosen;
      return { ...chosen, value: { ...chosen.value, cameras: chosen.value.cameras.map((record) => ({ ...record, id: `user-${record.id}` })) } };
    });
    await runMaskCustomGenerate(inputs({ ...planOf([[0]], null), userCameras: [camera] }), deps);
    const sheet = (deps.engine.captureLabelledSheet as unknown as Mock).mock.calls[0]![3] as { id: string }[];
    expect(sheet.map((record) => record.id)).toEqual(['core-0', 'core-1', 'core-2', 'core-3', 'core-4', 'core-5']);
    expect(calls.captures.map((capture) => capture.label)).toEqual(['core:user-core-0']);
  });

  it('custom-cameras R22 choosing the canonical six does not move the capture progress', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const { deps, calls, inputs } = makeMaskCustomRun();
    // Every engine step that takes progress hooks reports that it finished.
    for (const name of ['chooseCameras', 'measureTrimRects', 'captureSheet'] as const) {
      const step = deps.engine[name] as unknown as Mock<(...args: unknown[]) => unknown>;
      const original = step.getMockImplementation()!;
      step.mockImplementation((...args) => {
        for (const arg of args) (arg as { onProgress?: (update: { fraction: number }) => void } | null | undefined)?.onProgress?.({ fraction: 1 });
        return original(...args);
      });
    }
    await runMaskCustomGenerate(inputs({ ...planOf([[0]], null), userCameras: [camera] }), deps);
    const fractions = calls.reported.filter(([step]) => step === 'capture').map(([, fraction]) => fraction as number);
    expect(fractions.length).toBeGreaterThan(0);
    expect(fractions).toEqual([...fractions].sort((a, b) => a - b));
  });

  it('custom-cameras R21 a failed sheet of a plan with user cameras is named by them', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const { deps, inputs } = makeMaskCustomRun({ failGenerationOf: [SHEET_A] });
    const outcome = await runMaskCustomGenerate(inputs({ ...planOf([[0]], null), userCameras: [camera] }), deps);
    expect(outcome).toMatchObject({ ok: false });
    if (!outcome.ok) expect(outcome.error.message).toMatch(/^Image 1 \(Camera 1\): /);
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
    expect(again.calls.captures.filter((capture) => capture.options?.style?.kind === 'albedo')).toHaveLength(0);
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

describe('runMaskCustomGenerate: Keep without image N (mask-generation R22, amended 2026-11-24)', () => {
  type SavedMaskSet = { kind: string; images: unknown[]; sheetRequests: unknown[]; cameras: { imageIndex: number | null }[]; maskPlan: { describeModelId: string } };

  const failFirst = async (failing: string[], options: Parameters<typeof makeMaskCustomRun>[0] = {}) => {
    const first = makeMaskCustomRun({ failGenerationOf: failing, ...options });
    const failed = await runMaskCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    return failed;
  };
  const keepRun = async (failed: Awaited<ReturnType<typeof failFirst>>, options: Parameters<typeof makeMaskCustomRun>[0] & { saveFails?: boolean } = {}, over: Parameters<ReturnType<typeof makeMaskCustomRun>['inputs']>[1] = {}) => {
    const { saveFails = false, ...runOptions } = options;
    const keep = makeMaskCustomRun(runOptions);
    const saved: SavedMaskSet[] = [];
    const saveSet = async (_project: string, record: never) => {
      if (saveFails) return { ok: false as const, error: { code: 'storage-unavailable' as const, message: 'The disk is not available.' } };
      saved.push(record);
      keep.calls.log.push('record');
      return { ok: true as const, value: undefined };
    };
    const store = { ...keep.deps.store, saveSet } as typeof keep.deps.store;
    const outcome = await runMaskCustomGenerate(keep.inputs(plan(), { resume: failed.checkpoint, keepWithout: true, ...over }), { ...keep.deps, store });
    return { keep, saved, outcome };
  };

  it('mask-generation R22 Keep without builds the mask set from the sheets that came back, asks no model, and leaves the failed cameras unassigned', async () => {
    const failed = await failFirst([SHEET_B]);
    const { keep, saved, outcome } = await keepRun(failed);
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(keep.calls.requests).toEqual([]);
    expect(keep.mask.describeCalls).toHaveLength(0);
    expect(saved[0]!.kind).toBe('mask');
    expect(saved[0]!.images).toHaveLength(2);
    expect(saved[0]!.sheetRequests).toHaveLength(2);
    expect(saved[0]!.cameras.map((camera) => camera.imageIndex)).toEqual([0, null, null, null, 1, 1]);
  });

  it('mask-generation R22 Keep without is allowed when the first image failed: no mask image depends on another', async () => {
    const failed = await failFirst([SHEET_A]);
    expect(failed.failedSheets).toEqual([0]);
    const { saved, outcome } = await keepRun(failed);
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(saved[0]!.images).toHaveLength(2);
    expect(saved[0]!.cameras.map((camera) => camera.imageIndex)).toEqual([null, 0, null, 0, 1, 1]);
  });

  it('mask-generation R22 Keep without needs no key, no unlocked vault and no describe model: nothing is asked of any provider', async () => {
    const failed = await failFirst([SHEET_B]);
    const { keep, outcome } = await keepRun(failed, { locked: true, missingKeys: ['openai', 'gemini'] });
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(keep.deps.keys.ensureUnlocked).not.toHaveBeenCalled();
    expect(keep.calls.requests).toEqual([]);
    expect(keep.mask.describeCalls).toEqual([]);
  });

  it('mask-generation R22 Keep without with no validated image is refused and saves nothing', async () => {
    const failed = await failFirst([SHEET_A, SHEET_B, SHEET_C]);
    const { keep, outcome } = await keepRun(failed);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [] });
    expect(keep.calls.log).not.toContain('record');
    expect(keep.calls.requests).toEqual([]);
  });

  it('mask-generation R22 Keep without with no components in the checkpoint is refused and nothing is requested', async () => {
    const failed = await failFirst([SHEET_B]);
    const withoutComponents = { ...failed, checkpoint: { ...failed.checkpoint } };
    delete withoutComponents.checkpoint.components;
    const { keep, outcome } = await keepRun(withoutComponents);
    expect(outcome).toMatchObject({ ok: false });
    expect(keep.calls.requests).toEqual([]);
    expect(keep.mask.describeCalls).toEqual([]);
    expect(keep.calls.log).not.toContain('record');
  });

  it('mask-generation R22 a Keep without that fails to save names the sheets without an image again, so it stays offered', async () => {
    const failed = await failFirst([SHEET_B]);
    const { keep, outcome } = await keepRun(failed, { saveFails: true });
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1] });
    expect(keep.calls.requests).toEqual([]);
  });

  it('mask-generation R22 a failed Keep without leaves the checkpoint\'s used inputs and describing model as they were, so Retry is not locked to either', async () => {
    const failed = await failFirst([SHEET_B]);
    const used = failed.checkpoint.used;
    const describedBy = failed.checkpoint.describedBy;
    const { outcome } = await keepRun(failed, { saveFails: true }, { describe: { provider: 'openai', modelId: 'another-model' } });
    if (outcome.ok) throw new Error('expected a failure');
    expect(outcome.checkpoint.used).toEqual(used);
    expect(outcome.checkpoint.describedBy).toEqual(describedBy);
  });

  it('mask-generation R22 the checkpoint records the model that described, and the kept set uses it, not the one the panel names later', async () => {
    const failed = await failFirst([SHEET_B]);
    expect(failed.checkpoint.describedBy).toEqual({ provider: 'openai', modelId: 'gpt-6-luna' });
    const { saved, outcome } = await keepRun(failed, {}, { describe: { provider: 'openai', modelId: 'another-model' } });
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(saved[0]!.maskPlan.describeModelId).toBe('gpt-6-luna');
  });
});

describe('runMaskCustomGenerate: existing materials (mask-generation R24)', () => {
  it('mask-generation R24 the custom describe call lists the record rows and a reused name keeps its row id in the saved plan', async () => {
    const { deps, calls, inputs, mask } = makeMaskCustomRun();
    const base = await deps.store.loadProject('p1');
    if (!base.ok) throw new Error('fixture project');
    const masks = { componentIds: ['row-wood'], core: { rows: [{ label: 0, name: 'Wood', description: 'oak planks', location: '', defaultMaterial: 'Oak Wood' }] } };
    const saved: { maskPlan: { components: { id: string }[] } }[] = [];
    const store = {
      ...deps.store,
      loadProject: async () => ({ ok: true as const, value: { ...base.value, masks } }),
      saveSet: async (_project: string, record: never) => { saved.push(record); calls.log.push('record'); return { ok: true as const, value: undefined }; },
    };
    await runMaskCustomGenerate(inputs(plan()), { ...deps, store: store as never });
    expect(mask.describeCalls).toHaveLength(1);
    expect(mask.describeCalls[0]!.request.prompt).toBe(buildMaskDescribeText('a worn chest', [{ id: 'row-wood', name: 'Wood', description: 'oak planks', material: 'Oak Wood' }]));
    expect(saved[0]!.maskPlan.components[0]!.id).toBe('row-wood');
    expect(saved[0]!.maskPlan.components[1]!.id).not.toBe('row-wood');
  });
});

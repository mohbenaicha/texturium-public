import { describe, expect, it, vi } from 'vitest';
import type { CustomGenerateDeps } from '../../../src/app/generate/customTypes';
import { runCustomGenerate } from '../../../src/app/generate/runCustomGenerate';
import { AUX_VIEWS, GEMINI, labelOf, makeRun, planOf } from './customRunFakes';

const LEAD = 'core:core-0';
const SECOND = 'core:core-1,core-3';
const THIRD = 'core:core-4,core-5';
const AUX = `aux:${Array.from({ length: AUX_VIEWS }, (_, i) => `aux-${i}`).join(',')}`;
const OVERVIEW = 'core:core-0,core-1,core-3,core-4,core-5';
const plan = () => planOf([[0], [1, 3], [4, 5]]); // camera 2 (Back) stays unassigned; the aux sheet is the fourth image

const deferred = () => {
  let release!: () => void;
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
};

describe('runCustomGenerate: the run', () => {
  it('custom R10 asks for aux views at least 10 and at most 20, from the assigned cores only; no aux sheet asks for none', async () => {
    const withAux = makeRun();
    await runCustomGenerate(withAux.inputs(plan()), withAux.deps);
    expect(withAux.calls.chooseOptions[0]).toMatchObject({ enabledCores: [0, 1, 3, 4, 5], minAux: 10, maxAux: 20 });
    const without = makeRun();
    await runCustomGenerate(without.inputs(planOf([[0, 1, 2]], null)), without.deps);
    expect(without.calls.chooseOptions[0]).toMatchObject({ stopRule: 'count', count: 0, maxAux: 0 });
  });

  it('custom R12 every sheet is captured with the atlas render and the tile border of the settings, in plan order with the aux sheet last', async () => {
    const { deps, calls, inputs } = makeRun();
    await runCustomGenerate(inputs(plan(), { atlasRender: 'wireframe' }), deps);
    const sheets = calls.captures.filter((capture) => capture.label !== OVERVIEW);
    expect(sheets.map((capture) => [capture.imageIndex, capture.label])).toEqual([[0, LEAD], [1, SECOND], [2, THIRD], [3, AUX]]);
    expect(sheets.every((capture) => capture.options?.style?.kind === 'wireframe' &&capture.options.tileBorder === true)).toBe(true);
    expect(calls.captured).toEqual([0, 1, 2, 3]);
  });

  it('custom-cameras R20 a plan with user cameras has its cameras chosen as the core views, with or without an aux sheet; another plan passes none', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    for (const user of [planOf([[0]]), planOf([[0]], null)]) {
      const run = makeRun();
      await runCustomGenerate(run.inputs({ ...user, userCameras: [camera] }), run.deps);
      expect(run.calls.chooseOptions[0]).toMatchObject({ coreViews: [camera], enabledCores: [0] });
    }
    const canonical = makeRun();
    await runCustomGenerate(canonical.inputs(plan()), canonical.deps);
    expect(canonical.calls.chooseOptions[0]).not.toHaveProperty('coreViews');
  });

  it('custom-cameras R21 a failed sheet of a plan with user cameras is named by them', async () => {
    const camera = { azimuthDeg: 45, elevationDeg: 0, halfInRadii: 1, rightInRadii: 0, upInRadii: 0 };
    const run = makeRun({ failGenerationOf: ['core:core-0'] });
    const outcome = await runCustomGenerate(run.inputs({ ...planOf([[0]], null), userCameras: [camera] }), run.deps);
    expect(outcome).toMatchObject({ ok: false });
    if (!outcome.ok) expect(outcome.error.message).toMatch(/^Image 1 \(Camera 1\): /);
  });

  it('custom R15 the enhancer runs once, on one overview image of the assigned perspectives', async () => {
    const { deps, calls, inputs } = makeRun();
    await runCustomGenerate(inputs(plan()), deps);
    expect(calls.enhancer).toHaveLength(1);
    expect(calls.captures.filter((capture) => capture.label === OVERVIEW)).toHaveLength(1);
    expect((calls.enhancer[0] as { image: Blob }).image).toBeInstanceOf(Blob);
    expect(await (calls.enhancer[0] as { image: Blob }).image.text()).toBe(OVERVIEW);
    expect(calls.enhancedPrompts).toEqual(['a rusty steel object']);
  });

  it('custom R15 the enhancer is asked to describe the whole object, not only the visible side', async () => {
    const { deps, calls, inputs } = makeRun();
    await runCustomGenerate(inputs(plan()), deps);
    expect((calls.enhancer[0] as { prompt: string }).prompt).toMatch(/whole object, not only the side/i);
  });

  it('custom R41 the last answer is reused when the overview and what is asked are unchanged', async () => {
    const first = makeRun();
    await runCustomGenerate(first.inputs(plan()), first.deps);
    const snapshot = (first.deps.onEnhancerSnapshot as unknown as { mock: { calls: [unknown][] } }).mock.calls[0]![0] as never;
    const again = makeRun();
    await runCustomGenerate(again.inputs(plan(), { enhancerSnapshot: snapshot }), again.deps);
    expect(again.calls.enhancer).toHaveLength(0);
    expect(again.calls.enhancedPrompts).toEqual(['a rusty steel object']);
  });

  it('custom R13 the lead goes first with the user references; the others wait for it and get its image as their only reference', async () => {
    const { deps, calls, inputs } = makeRun();
    await runCustomGenerate(inputs(plan()), deps);
    expect(calls.requests[0]!.label).toBe(LEAD);
    expect(await Promise.all(calls.requests[0]!.request.references.map(labelOf))).toEqual(['user-ref']);
    for (const call of calls.requests.slice(1)) {
      expect(await Promise.all(call.request.references.map(labelOf))).toEqual([`img:${LEAD}`]);
      expect(call.request.prompt).toContain('Image 2 is the already textured image');
    }
    expect(calls.requests.map((call) => call.label).sort()).toEqual([AUX, LEAD, SECOND, THIRD].sort());
  });

  it('custom R16 after the lead, every other sheet is requested at once, before any of them answers', async () => {
    const hold = deferred();
    const answered: string[] = [];
    const { deps, calls, inputs } = makeRun({ gate: (label) => (label === LEAD ? undefined : hold.promise.then(() => { answered.push(label); })) });
    const running = runCustomGenerate(inputs(plan()), deps);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(calls.requests.map((call) => call.label)).toHaveLength(4);
    expect(answered).toEqual([]);
    hold.release();
    expect(await running).toMatchObject({ ok: true });
  });

  it('custom R16 the progress bar of the generate step is the share of finished sheets, one step per sheet (the "N of M" label is ProgressSteps\'s, tested there)', async () => {
    const { deps, calls, inputs } = makeRun();
    await runCustomGenerate(inputs(plan()), deps);
    const generating = calls.reported.filter(([step]) => step === 'generate').map(([, fraction]) => fraction);
    expect(generating.at(-1)).toBe(1);
    expect(generating).toContain(0.25); // the lead alone is one of four
    expect([...generating].sort((a, b) => a - b)).toEqual(generating);
    expect(generating.every((fraction) => fraction * 4 === Math.round(fraction * 4))).toBe(true); // always a whole number of the four sheets
  });

  it('custom R17 each returned image is checked against its own sheet', async () => {
    const { deps, inputs } = makeRun();
    await runCustomGenerate(inputs(plan()), deps);
    const aspects = (deps.engine.validateReturned as unknown as { mock: { calls: [Blob, { aspect: number }][] } }).mock.calls.map((call) => call[1].aspect);
    expect(aspects).toHaveLength(4);
    expect(aspects.every((aspect) => aspect > 0)).toBe(true);
  });

  it('custom R20 files first, then the record, then the session; the set holds every image and the unassigned camera is off', async () => {
    const { deps, calls, inputs, session } = makeRun();
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(calls.log).toEqual(['blob sets/set-1/images/0', 'blob sets/set-1/images/1', 'blob sets/set-1/images/2', 'blob sets/set-1/images/3', 'record', 'createSession']);
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(outcome.value.session).toBe(session);
    expect(outcome.value.enhancedPrompt).toBe('a rusty steel object');
    expect(outcome.value.set.images).toHaveLength(4);
    expect(outcome.value.set.cameras.slice(0, 6).map((camera) => camera.imageIndex)).toEqual([0, 1, null, 1, 2, 2]);
    expect(outcome.value.set.cameras).toHaveLength(6 + AUX_VIEWS);
  });
});

describe('runCustomGenerate: failure, Retry and cancel', () => {
  it('custom R18 a failed lead stops the run before any other sheet starts and keeps what exists', async () => {
    const { deps, calls, inputs } = makeRun({ failGenerationOf: [LEAD] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, step: 'generate', failedSheets: [0], error: { category: 'rate-limit', retryable: true } });
    expect(calls.requests.map((call) => call.label)).toEqual([LEAD]);
    if (outcome.ok) return;
    expect(outcome.checkpoint.enhancedPrompt).toBe('a rusty steel object');
    expect(outcome.checkpoint.sheets.map((sheet) => sheet.captured !== undefined)).toEqual([true, true, true, true]);
    expect(calls.log).toEqual([]);
  });

  it('custom R18 a failed follower lets the running ones finish; nothing is written', async () => {
    const { deps, calls, inputs } = makeRun({ failGenerationOf: [SECOND] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1] });
    if (outcome.ok) return;
    expect(outcome.error.message).toMatch(/^Image 2 \(Right, Left\): /);
    expect(outcome.checkpoint.sheets.map((sheet) => sheet.image !== undefined)).toEqual([true, false, true, true]);
    expect(calls.log).toEqual([]);
  });

  it('custom R17 a wrong-shaped answer names its sheet and is a retryable validation failure', async () => {
    const { deps, inputs } = makeRun({ failValidationOf: [THIRD] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, step: 'validate', failedSheets: [2], error: { category: 'validation', retryable: true } });
  });

  it('custom R18 Retry asks only for the sheets without an image, reuses captures and the enhanced prompt, and keeps the first run\'s inputs', async () => {
    const first = makeRun({ failGenerationOf: [SECOND, AUX] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    expect(failed.failedSheets).toEqual([1, 3]);

    const retry = makeRun();
    const outcome = await runCustomGenerate(retry.inputs(planOf([[0, 1, 2, 3, 4, 5]], null), { prompt: 'something else', resume: failed.checkpoint }), retry.deps);
    expect(outcome).toMatchObject({ ok: true });
    expect(retry.calls.requests.map((call) => call.label).sort()).toEqual([AUX, SECOND].sort());
    expect(retry.calls.enhancer).toHaveLength(0);
    expect(retry.calls.captures).toHaveLength(0);
    expect(retry.calls.chooseOptions).toHaveLength(0);
    if (outcome.ok) {
      expect(outcome.value.set.prompt).toBe('rusty steel');
      expect(outcome.value.set.images).toHaveLength(4);
    }
    expect(retry.calls.captured).toEqual([0, 1, 2, 3]);
  });

  it('custom R18 Retry after a wrong-shaped answer asks that sheet again', async () => {
    const first = makeRun({ failValidationOf: [THIRD] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const retry = makeRun();
    await runCustomGenerate(retry.inputs(plan(), { resume: failed.checkpoint }), retry.deps);
    expect(retry.calls.requests.map((call) => call.label)).toEqual([THIRD]);
  });

  it('custom R18 a Cancel during the lead starts no other sheet and ends as a cancel', async () => {
    const cancel: { now: () => void } = { now: () => undefined };
    const { deps, calls, inputs } = makeRun({ gate: async () => cancel.now() });
    cancel.now = () => calls.abort!.abort();
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(calls.requests.map((call) => call.label)).toEqual([LEAD]);
    expect(calls.log).toEqual([]);
  });

  it('custom R18 a Cancel while the others run keeps no late image and writes nothing', async () => {
    const hold = deferred();
    const { deps, calls, inputs } = makeRun({ gate: (label) => (label === LEAD ? undefined : hold.promise) });
    const running = runCustomGenerate(inputs(plan()), deps);
    await new Promise((resolve) => setTimeout(resolve, 20));
    calls.abort!.abort();
    hold.release();
    const outcome = await running;
    expect(outcome).toMatchObject({ ok: false, error: { category: 'aborted' } });
    if (outcome.ok) return;
    expect(outcome.checkpoint.sheets.slice(1).every((sheet) => sheet.returned === undefined && sheet.image === undefined)).toBe(true);
    expect(calls.log).toEqual([]);
  });

  it('custom R19 a locked vault ends the run before anything is captured or requested', async () => {
    const { deps, calls, inputs } = makeRun({ locked: true });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, error: { category: 'auth' } });
    expect(calls.requests).toEqual([]);
    expect(calls.captures).toEqual([]);
  });

  it('custom R19 a sheet whose provider has no key fails as an auth failure, naming the sheet; the other providers still run', async () => {
    const { deps, calls, inputs } = makeRun({ missingKeys: ['gemini'] });
    const mixed = { ...plan(), sheets: plan().sheets.map((sheet, index) => (index === 1 ? { ...sheet, settings: GEMINI } : sheet)) };
    const outcome = await runCustomGenerate(inputs(mixed), deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1], error: { category: 'auth' } });
    expect(calls.requests.map((call) => call.label).sort()).toEqual([AUX, LEAD, THIRD].sort());
  });

  it('custom R18 with several failed follower sheets the run is retryable when any of them is, and every failed sheet is named', async () => {
    const { deps, inputs } = makeRun({ refuseGenerationOf: [SECOND], failGenerationOf: [THIRD] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1, 2], error: { retryable: true } });
    if (outcome.ok) return;
    expect(outcome.error.details).toMatch(/Image 2.*refused/s);
    expect(outcome.error.details).toMatch(/Image 3.*Too many requests/s);
  });

  it('custom R20 a record that cannot be saved ends the run with a storage failure and no session', async () => {
    const { deps, calls, inputs } = makeRun({ saveFails: true });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, step: 'validate', error: { category: 'storage-failed' } });
    expect(calls.log).toContain('delete set-1');
    expect(calls.log).not.toContain('createSession');
  });
});

describe('runCustomGenerate: Keep without image N', () => {
  it('custom R29 builds the set from the validated sheets without asking any model again', async () => {
    const first = makeRun({ failGenerationOf: [SECOND, AUX] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');

    const keep = makeRun();
    const outcome = await runCustomGenerate(keep.inputs(plan(), { resume: failed.checkpoint, keepWithout: true }), keep.deps);
    expect(keep.calls.requests).toEqual([]);
    expect(keep.calls.enhancer).toHaveLength(0);
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(outcome.value.set.images).toHaveLength(2);
    expect(outcome.value.set.cameras.slice(0, 6).map((camera) => camera.imageIndex)).toEqual([0, null, null, null, 1, 1]);
    expect(outcome.value.set.cameras).toHaveLength(6);
    expect(outcome.value.set.selection.auxCameraIds).toEqual([]);
  });

  it('custom R29 a Keep without that fails to save still names the sheets without an image, so Keep without stays offered and nothing is requested', async () => {
    const first = makeRun({ failGenerationOf: [SECOND, AUX] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');

    const keep = makeRun({ saveFails: true });
    const outcome = await runCustomGenerate(keep.inputs(plan(), { resume: failed.checkpoint, keepWithout: true }), keep.deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1, 3], error: { category: 'storage-failed' } });
    expect(keep.calls.requests).toEqual([]);
  });

  it('custom R29 is refused when the lead has no image', async () => {
    const first = makeRun({ failGenerationOf: [LEAD] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const keep = makeRun();
    const outcome = await runCustomGenerate(keep.inputs(plan(), { resume: failed.checkpoint, keepWithout: true }), keep.deps);
    expect(outcome).toMatchObject({ ok: false });
    expect(keep.calls.log).toEqual([]);
  });

  it('custom R29 needs no key, no enhancer and no unlocked vault: nothing is asked of any provider', async () => {
    const first = makeRun({ failGenerationOf: [SECOND, AUX] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');

    const keep = makeRun({ locked: true, missingKeys: ['openai', 'gemini'] });
    const outcome = await runCustomGenerate(keep.inputs(plan(), { resume: failed.checkpoint, keepWithout: true, enhancer: null }), keep.deps);
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(keep.deps.keys.ensureUnlocked).not.toHaveBeenCalled();
    expect(keep.calls.requests).toEqual([]);
    expect(keep.calls.enhancer).toEqual([]);
    expect(outcome.value.set.images).toHaveLength(2);
  });

  it('custom R29 a checkpoint without the enhanced prompt cannot be kept, and the enhancer is not asked to make one', async () => {
    const first = makeRun({ failGenerationOf: [SECOND] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const withoutPrompt = { ...failed.checkpoint };
    delete withoutPrompt.enhancedPrompt;
    const keep = makeRun();
    const outcome = await runCustomGenerate(keep.inputs(plan(), { resume: withoutPrompt, keepWithout: true }), keep.deps);
    expect(outcome).toMatchObject({ ok: false });
    expect(keep.calls.enhancer).toEqual([]);
    expect(keep.calls.requests).toEqual([]);
    expect(keep.calls.log).toEqual([]);
  });

  it('custom R22 R29 Keep without keeps the aux views chosen at run start and leaves the failed cameras unassigned; no view is chosen again', async () => {
    const first = makeRun({ failGenerationOf: [SECOND] });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const chosenAtStart = failed.checkpoint.selection!.selection.auxCameraIds;

    const keep = makeRun();
    const outcome = await runCustomGenerate(keep.inputs(plan(), { resume: failed.checkpoint, keepWithout: true }), keep.deps);
    if (!outcome.ok) throw new Error(outcome.error.message);
    expect(keep.calls.chooseOptions).toEqual([]);
    const { cameras, selection } = outcome.value.set;
    expect(selection.auxCameraIds).toEqual(chosenAtStart);
    expect(cameras.slice(6).map((camera) => camera.id)).toEqual(chosenAtStart);
    expect(cameras.slice(0, 6).map((camera) => camera.imageIndex)).toEqual([0, null, null, null, 1, 1]);
    expect(cameras.slice(6).every((camera) => camera.imageIndex === 2)).toBe(true);
  });
});

describe('runCustomGenerate: late results after Cancel (custom R18)', () => {
  it('custom R18 an enhancer answer that arrives after Cancel is kept nowhere: not in the checkpoint, not reported, no snapshot', async () => {
    const hold = deferred();
    const { deps, calls, inputs } = makeRun({ enhancerGate: () => hold.promise });
    const running = runCustomGenerate(inputs(plan()), deps);
    await vi.waitFor(() => expect(calls.enhancer).toHaveLength(1));
    calls.abort!.abort();
    hold.release();
    const outcome = await running;
    expect(outcome).toMatchObject({ ok: false, error: { category: 'aborted' } });
    if (outcome.ok) return;
    expect(outcome.checkpoint.enhancedPrompt).toBeUndefined();
    expect(calls.enhancedPrompts).toEqual([]);
    expect(deps.onEnhancerSnapshot).not.toHaveBeenCalled();
    expect(calls.requests).toEqual([]);
  });

  it('custom R18 a snapshot that finishes after Cancel is neither kept in the checkpoint nor reported', async () => {
    const { deps, calls, inputs } = makeRun({ onCapture: (label) => label === SECOND && calls.abort!.abort() });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, error: { category: 'aborted' } });
    if (outcome.ok) return;
    expect(outcome.checkpoint.sheets[0]?.captured).toBeDefined();
    expect(outcome.checkpoint.sheets[1]?.captured).toBeUndefined();
    expect(calls.captured).toEqual([0]);
    expect(calls.requests).toEqual([]);
  });
});

describe('runCustomGenerate: the lead image as a reference (custom R13)', () => {
  const marked = (log: number[] = []): CustomGenerateDeps['scaleImage'] => async (image, maxPx) => {
    log.push(maxPx);
    return { ok: true, value: new Blob([`scaled(${await image.text()})`]) };
  };

  it('custom R13 the lead\'s image is scaled to the reference size like the user\'s references before the other sheets get it', async () => {
    const sizes: number[] = [];
    const { deps, calls, inputs } = makeRun({ scaleImage: marked(sizes) });
    await runCustomGenerate(inputs(plan(), { referenceImageMaxPx: 512 }), deps);
    expect(await Promise.all(calls.requests[0]!.request.references.map(labelOf))).toEqual(['scaled(user-ref)']);
    for (const call of calls.requests.slice(1)) expect(await Promise.all(call.request.references.map(labelOf))).toEqual([`scaled(img:${LEAD})`]);
    expect(sizes.filter((size) => size === 512)).toHaveLength(2); // the user's reference once, the lead's image once for all
  });

  it('custom R13 Original (no cap) sends the lead\'s image as it came back', async () => {
    const { deps, calls, inputs } = makeRun({ scaleImage: marked() });
    await runCustomGenerate(inputs(plan(), { referenceImageMaxPx: null }), deps);
    for (const call of calls.requests.slice(1)) expect(await Promise.all(call.request.references.map(labelOf))).toEqual([`img:${LEAD}`]);
  });

  it('custom R13 a lead image that cannot be resized fails the other sheets as retryable, asks no model for them, and Retry resizes it again', async () => {
    const broken: CustomGenerateDeps['scaleImage'] = async (image, maxPx) => {
      const text = await image.text();
      return text.startsWith('img:') && maxPx === 512 ? { ok: false, error: 'no canvas' } : { ok: true, value: image };
    };
    const first = makeRun({ scaleImage: broken });
    const failed = await runCustomGenerate(first.inputs(plan(), { referenceImageMaxPx: 512 }), first.deps);
    expect(failed).toMatchObject({ ok: false, step: 'generate', failedSheets: [1, 2, 3], error: { retryable: true, details: 'no canvas' } });
    expect(first.calls.requests.map((call) => call.label)).toEqual([LEAD]);
    if (failed.ok) return;

    const retry = makeRun();
    const outcome = await runCustomGenerate(retry.inputs(plan(), { resume: failed.checkpoint }), retry.deps);
    expect(outcome).toMatchObject({ ok: true });
    expect(retry.calls.requests.map((call) => call.label).sort()).toEqual([AUX, SECOND, THIRD].sort());
  });
});

describe('runCustomGenerate: the snapshot size and the graphics card (custom R12)', () => {
  it('custom R12 the long side of a snapshot is also capped at the graphics card\'s maximum texture size, so a weak card renders smaller instead of refusing', async () => {
    const roomy = makeRun({ listCanvases: () => [{ width: 3072, height: 2048 }, { width: 2048, height: 3072 }, { width: 2048, height: 2048 }] });
    await runCustomGenerate(roomy.inputs(planOf([[0, 1, 2, 3, 4, 5]], null)), roomy.deps);
    const weak = makeRun({ maxTextureSize: 1024, listCanvases: () => [{ width: 3072, height: 2048 }, { width: 2048, height: 3072 }, { width: 2048, height: 2048 }] });
    await runCustomGenerate(weak.inputs(planOf([[0, 1, 2, 3, 4, 5]], null)), weak.deps);
    const longSide = (calls: typeof roomy.calls) => Math.max(calls.captures[0]!.renderCanvas.width, calls.captures[0]!.renderCanvas.height); // the first capture is the sheet, the overview comes after
    expect(longSide(roomy.calls)).toBe(2048);
    expect(longSide(weak.calls)).toBe(1024);
  });
});

describe('runCustomGenerate: mixed failures (custom R18)', () => {
  it('custom R18 a retryable failure first and a refusal later: the error shown is the retryable one and the details list both', async () => {
    const { deps, inputs } = makeRun({ failGenerationOf: [SECOND], refuseGenerationOf: [THIRD] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1, 2], error: { category: 'rate-limit', retryable: true } });
    if (outcome.ok) return;
    expect(outcome.error.details).toMatch(/Image 2.*Too many requests.*\n.*Image 3.*refused/s);
  });

  it('custom R18 a validation failure and a refusal: retryable, and the details name both images', async () => {
    const { deps, inputs } = makeRun({ failValidationOf: [SECOND], refuseGenerationOf: [THIRD] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1, 2], error: { category: 'validation', retryable: true } });
    if (outcome.ok) return;
    expect(outcome.error.details).toMatch(/Image 2.*\n.*Image 3.*refused/s);
  });

  it('custom R18 when no failed sheet can be asked again the run is not retryable and the details still list every failure', async () => {
    const { deps, inputs } = makeRun({ refuseGenerationOf: [SECOND, THIRD] });
    const outcome = await runCustomGenerate(inputs(plan()), deps);
    expect(outcome).toMatchObject({ ok: false, failedSheets: [1, 2], error: { category: 'moderation', retryable: false } });
    if (outcome.ok) return;
    expect(outcome.error.details).toMatch(/Image 2.*refused.*\n.*Image 3.*refused/s);
  });
});

describe('runCustomGenerate: Retry across a vault that locked or unlocked mid-run (custom R19)', () => {
  it('custom R19 sheets that start after the vault locked fail as auth and retryable; Retry asks to unlock again and asks only those sheets', async () => {
    let locked = false;
    const first = makeRun({ getKey: () => (locked ? null : 'secret'), gate: (label) => { if (label === LEAD) locked = true; return undefined; } });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    expect(failed).toMatchObject({ ok: false, failedSheets: [1, 2, 3], error: { category: 'auth', retryable: true } });
    if (failed.ok) return;
    expect(failed.checkpoint.sheets[0]?.image).toBeDefined();

    const retry = makeRun();
    const outcome = await runCustomGenerate(retry.inputs(plan(), { resume: failed.checkpoint }), retry.deps);
    expect(outcome).toMatchObject({ ok: true });
    expect(retry.deps.keys.ensureUnlocked).toHaveBeenCalledTimes(1);
    expect(retry.calls.requests.map((call) => call.label).sort()).toEqual([AUX, SECOND, THIRD].sort());
  });

  it('custom R19 a Retry whose unlock is refused ends as auth with the checkpoint intact, and asks nobody', async () => {
    let locked = false;
    const first = makeRun({ getKey: () => (locked ? null : 'secret'), gate: (label) => { if (label === LEAD) locked = true; return undefined; } });
    const failed = await runCustomGenerate(first.inputs(plan()), first.deps);
    if (failed.ok) throw new Error('expected a failure');

    const retry = makeRun({ locked: true });
    const outcome = await runCustomGenerate(retry.inputs(plan(), { resume: failed.checkpoint }), retry.deps);
    expect(outcome).toMatchObject({ ok: false, error: { category: 'auth' } });
    expect(retry.calls.requests).toEqual([]);
    if (outcome.ok) return;
    expect(outcome.checkpoint.sheets[0]?.image).toBeDefined();
    expect(outcome.checkpoint.enhancedPrompt).toBe('a rusty steel object');
  });
});

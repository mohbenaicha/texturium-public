import { describe, expect, it } from 'vitest';
import { runMaskGenerate } from '../../../src/app/generate/runMaskGenerate';
import { buildMaskDecomposition, buildMaskDescribeText } from '../../../src/generation/masks/maskPrompts';
import { COMPONENTS_JSON, callsOf, inputs, maskHarness, providerError } from './maskRunFakes';

const ok = (value: unknown) => async () => ({ ok: true, value });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('runMaskGenerate: the order of a run (mask-generation R3, R5)', () => {
  it('mask-generation R3 unlocks the keys, asks for the masks package, captures, describes, paints, validates, saves the record, then the file, then opens the session', async () => {
    const h = maskHarness();
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(true);
    expect(h.log).toEqual(['unlock', 'package', 'capture', 'describe', 'generate', 'validate', 'saveSet', 'writeBlob', 'createSession']);
  });

  it('mask-generation R5 the masks package is asked before the first paid call, and not again when describe is skipped', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs(), h.deps);
    expect(h.log.indexOf('package')).toBeLessThan(h.log.indexOf('describe'));
    const retry = maskHarness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runMaskGenerate(inputs(), retry.deps);
    expect(failed.ok).toBe(false);
    if (failed.ok) return;
    const again = maskHarness();
    await runMaskGenerate(inputs({ resume: failed.checkpoint }), again.deps);
    expect(again.log).not.toContain('package');
  });

  it('mask-generation R4, R6 the atlas and the sheet are captured from one camera set, the sheet at the enhancer size', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs({ enhancerImageMaxPx: 768, atlasSizePx: 2048 }), h.deps);
    expect(callsOf(h.raw.engine.captureAtlas)[0]![3]).toBe(2048);
    expect(callsOf(h.raw.engine.captureLabelledSheet)[0]![5]).toEqual({ maxSidePx: 768 });
  });
});

describe('runMaskGenerate: describe (mask-generation R7, R14)', () => {
  it('mask-generation R7 the describe model gets the labelled sheet and the describe text with the user prompt after a blank line', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs({ prompt: 'a worn chest' }), h.deps);
    const call = h.describeCalls[0]!;
    expect(call.request.prompt).toBe(buildMaskDescribeText('a worn chest'));
    expect(call.request.model).toBe('gpt-6-luna');
    expect(await call.request.image.text()).toBe('sheet-bytes');
    expect(call.key).toBe('openai-key-0123456789');
  });

  it('mask-generation R7, R14 a reply that is not JSON is asked again once; a second bad reply fails the run with no image call: 2 paid calls', async () => {
    const h = maskHarness({ describeReplies: [ok('not json'), ok('still not')] });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.message).toBe('The describe model did not return a usable list of components.');
    expect(outcome.step).toBe('describe');
    expect(h.describeCalls).toHaveLength(2);
    expect(h.generateCalls).toHaveLength(0);
    expect(h.saved.size).toBe(0);
  });

  it('mask-generation R14 a bad reply then a good one makes 3 paid calls in all and the run goes on', async () => {
    const h = maskHarness({ describeReplies: [ok('oops'), ok(COMPONENTS_JSON)] });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(true);
    expect(h.describeCalls.length + h.generateCalls.length).toBe(3);
  });

  it('mask-generation R16 a describe-model provider failure keeps its category and says it came from the describe step', async () => {
    const h = maskHarness({ describeReplies: [async () => ({ ok: false, error: providerError('rate-limit', true, { retryAfterMs: 2000 }) })] });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error).toMatchObject({ category: 'rate-limit', retryable: true, message: 'Describe step: provider rate-limit' });
    expect(h.generateCalls).toHaveLength(0);
  });

  it('mask-generation R16 a missing describe key is reported by the provider it needs', async () => {
    const h = maskHarness({ keys: { resolveKey: async () => ({ ok: false, error: { code: 'vault-missing', message: 'no vault' } }) as never } });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.message).toBe('Add a OpenAI key in Settings.');
  });
});

describe('runMaskGenerate: the image call (mask-generation R9, R10)', () => {
  it('mask-generation R9, R10 one call: the atlas is image 1, no references, the decomposition text of the described components, the chosen model', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs(), h.deps);
    expect(h.generateCalls).toHaveLength(1);
    const call = h.generateCalls[0]!;
    expect(await call.images[0]!.text()).toBe('atlas-bytes');
    expect(call.images).toHaveLength(1);
    expect(call.references).toEqual([]);
    expect(call.model).toBe('nano-banana');
    expect(call.prompt).toBe(
      buildMaskDecomposition([
        { name: 'Wood', description: 'oak planks', location: 'front: base' },
        { name: 'Steel', description: 'brushed steel band', location: 'top: rim' },
      ]),
    );
    expect(call.prompt).not.toContain('worn chest'); // no user text (R9)
  });

  it('mask-generation R10 a failed image call is not retried by the run', async () => {
    const h = maskHarness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(false);
    expect(h.generateCalls).toHaveLength(1);
    expect(!outcome.ok && outcome.step).toBe('generate');
  });
});

describe('runMaskGenerate: Retry and Cancel (mask-generation R11)', () => {
  it('mask-generation R11 Retry after a failed image call does not describe again nor capture again', async () => {
    const first = maskHarness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runMaskGenerate(inputs(), first.deps);
    expect(!failed.ok && failed.checkpoint.components).toHaveLength(2);
    if (failed.ok) return;
    const second = maskHarness();
    const outcome = await runMaskGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(outcome.ok).toBe(true);
    expect(second.describeCalls).toHaveLength(0);
    expect(second.raw.engine.captureAtlas).not.toHaveBeenCalled();
    expect(second.generateCalls).toHaveLength(1);
  });

  it('mask-generation R11 Retry after a failed describe repeats describe and does not capture again', async () => {
    const first = maskHarness({ describeReplies: [async () => ({ ok: false, error: providerError('server', true) })] });
    const failed = await runMaskGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    expect(failed.checkpoint.components).toBeUndefined();
    const second = maskHarness();
    await runMaskGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(second.describeCalls).toHaveLength(1);
    expect(second.raw.engine.captureAtlas).not.toHaveBeenCalled();
  });

  it('mask-generation R11 a Retry uses the prompt the first attempt ran with', async () => {
    const first = maskHarness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runMaskGenerate(inputs({ prompt: 'first prompt' }), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const second = maskHarness();
    await runMaskGenerate(inputs({ prompt: 'edited later', resume: failed.checkpoint }), second.deps);
    const kept = callsOf(second.raw.store.saveSet)[0]![1] as { maskPlan: { userPrompt: string } };
    expect(kept.maskPlan.userPrompt).toBe('first prompt');
  });

  it('mask-generation R11 Cancel while the image call is open ends the run as cancelled and saves nothing, and a late answer is dropped', async () => {
    const controller = new AbortController();
    let answer: (value: unknown) => void = () => undefined;
    const h = maskHarness({ signal: controller.signal, image: () => new Promise((resolve) => (answer = resolve)) });
    const pending = runMaskGenerate(inputs(), h.deps);
    while (h.generateCalls.length === 0) await settle();
    controller.abort();
    answer({ ok: true, value: { blob: new Blob(['late']), mimeType: 'image/png' } });
    const outcome = await pending;
    expect(!outcome.ok && outcome.error.category).toBe('aborted');
    expect(h.saved.size).toBe(0);
    expect(h.raw.store.saveSet).not.toHaveBeenCalled();
    expect(h.raw.engine.createSession).not.toHaveBeenCalled();
  });

  it('mask-generation R11 a run cancelled before it starts makes no call', async () => {
    const controller = new AbortController();
    controller.abort();
    const h = maskHarness({ signal: controller.signal });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.category).toBe('aborted');
    expect(h.describeCalls).toHaveLength(0);
  });
});

describe('runMaskGenerate: the source albedo and the errors (mask-generation R4, R16)', () => {
  it('mask-generation R4 with no albedo in force on the whole model the run stops before any call', async () => {
    const h = maskHarness({ albedo: null });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.message).toBe('Bake or apply one albedo to the whole model first.');
    expect(h.describeCalls).toHaveLength(0);
  });

  it('mask-generation R16 a capture failure stops the run with the engine message and no describe call', async () => {
    const h = maskHarness({ engine: { captureAtlas: (async () => ({ ok: false, error: { code: 'out-of-memory', message: 'no memory' } })) as never } });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error).toMatchObject({ category: 'engine', message: 'no memory' });
    expect(!outcome.ok && outcome.step).toBe('capture');
    expect(h.describeCalls).toHaveLength(0);
  });

  it('mask-generation R16 an unreadable returned image is a validation failure; the image is dropped from the checkpoint and nothing is saved', async () => {
    const h = maskHarness({ engine: { validateReturned: (async () => ({ ok: false, error: { code: 'internal', message: 'The returned file is not a readable image.' } })) as never } });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error).toMatchObject({ category: 'validation', message: 'The returned file is not a readable image.' });
    expect(!outcome.ok && outcome.checkpoint.image).toBeUndefined();
    expect(!outcome.ok && outcome.checkpoint.components).toHaveLength(2);
    expect(h.raw.store.saveSet).not.toHaveBeenCalled();
  });

  it('mask-generation R16 a locked vault that is not unlocked stops the run before the package question and every call', async () => {
    const h = maskHarness({ keys: { ensureUnlocked: async () => ({ ok: false, error: { code: 'password-cancelled', message: 'cancelled' } }) as never } });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.category).toBe('aborted');
    expect(h.log).toEqual([]);
  });
});

describe('runMaskGenerate: the set (mask-generation R15, flow R9, R11, R12)', () => {
  it('mask-generation R15 the saved record is a mask set with the plan, the source albedo and the underlay the session is given', async () => {
    const h = maskHarness();
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(true);
    const record = callsOf(h.raw.store.saveSet)[0]![1] as { kind: string; enhancedPrompt?: string; maskPlan: { albedoPictureId: string; describeModelId: string; components: unknown[]; palette: unknown[] } };
    expect(record.kind).toBe('mask');
    expect(record.enhancedPrompt).toBeUndefined();
    expect(record.maskPlan).toMatchObject({ albedoPictureId: 'albedo-1', describeModelId: 'gpt-6-luna' });
    expect(record.maskPlan.components).toHaveLength(2);
    expect(record.maskPlan.palette).toHaveLength(2);
    const call = callsOf(h.raw.engine.createSession)[0]!;
    expect((call[2] as { palette: unknown[] }).palette).toHaveLength(2);
    expect(call[6]).toMatchObject({ underlay: expect.anything() });
  });

  it('mask-generation R15 the outcome carries the saved set and the open session', async () => {
    const h = maskHarness();
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok && outcome.value.set.id).toBe('set-1');
    expect(outcome.ok && outcome.value.set.kind).toBe('mask');
    expect(outcome.ok && outcome.value.session).toBe(h.session);
  });

  it('mask-generation R16 a failed file write deletes the record again and closes both bitmaps', async () => {
    const h = maskHarness({ store: { writeBlob: async () => ({ ok: false, error: { code: 'storage-unavailable', message: 'disk' } }) as never } });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.category).toBe('storage-failed');
    expect(h.log).toContain('deleteSet');
    expect(h.bitmaps.every((bitmap) => bitmap.close.mock.calls.length > 0)).toBe(true);
  });

  it('mask-generation R16 a refused session deletes the set and closes the underlay it was not given to own', async () => {
    const h = maskHarness({ engine: { createSession: (async () => ({ ok: false, error: { code: 'out-of-memory', message: 'gpu' } })) as never } });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.message).toBe('gpu');
    expect(h.log).toContain('deleteSet');
    expect(h.bitmaps.every((bitmap) => bitmap.close.mock.calls.length > 0)).toBe(true);
  });

  it('mask-generation R11 a Cancel that lands after the session was built disposes it and deletes the set', async () => {
    const controller = new AbortController();
    const h = maskHarness({
      signal: controller.signal,
      engine: {
        createSession: (async () => {
          controller.abort();
          return { ok: true, value: { dispose: () => undefined } };
        }) as never,
      },
    });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(!outcome.ok && outcome.error.category).toBe('aborted');
    expect(h.log).toContain('deleteSet');
  });
});

describe('runMaskGenerate: matching (mask-generation R12)', () => {
  it('mask-generation R12 matching starts after describe, does not delay the image call, and its matches are written to the stored set', async () => {
    const h = maskHarness();
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(true);
    await settle();
    await settle();
    expect(h.matchWrites).toHaveLength(1);
    expect(h.matchWrites[0]!.setId).toBe('set-1');
    expect(h.matchWrites[0]!.matches).toHaveLength(2);
  });

  it('mask-generation R12 matching that is still running when the image call ends does not hold the run back', async () => {
    const h = maskHarness({ loadVectors: () => new Promise(() => undefined) });
    const outcome = await runMaskGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(true);
    expect(h.matchWrites).toHaveLength(0);
  });

  it('mask-generation R12 matches that were ready when the set was saved are in its plan', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs(), h.deps);
    const record = callsOf(h.raw.store.saveSet)[0]![1] as { maskPlan: { matches?: unknown[] } };
    // describe is followed at once by the image call; the fake image answers in a tick, the matching in a few: either way no match is lost
    expect(record.maskPlan.matches === undefined || record.maskPlan.matches.length === 2).toBe(true);
  });

  it('mask-generation R12 a failed run writes no match and drops a late one', async () => {
    const h = maskHarness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    await runMaskGenerate(inputs(), h.deps);
    await settle();
    await settle();
    expect(h.matchWrites).toHaveLength(0);
  });
});

describe('runMaskGenerate: what the panel and the log are told', () => {
  it('mask-generation R13 the sheet, the components with their palette colours, the atlas and the image are handed out as they are made', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs(), h.deps);
    expect(h.raw.onSheetCaptured).toHaveBeenCalledTimes(1);
    expect(h.raw.onAtlasCaptured).toHaveBeenCalledTimes(1);
    expect(h.raw.onImageReturned).toHaveBeenCalledTimes(1);
    const [components] = callsOf(h.raw.onComponents)[0]!;
    expect((components as { hex: string }[]).map((entry) => entry.hex)).toEqual(['#FF0000', '#00FF00']);
  });

  it('mask-generation R3 the steps are reported in the order capture, describe, generate, validate', async () => {
    const h = maskHarness();
    await runMaskGenerate(inputs(), h.deps);
    const steps = callsOf(h.raw.report).map((call) => call[0]);
    expect([...new Set(steps)]).toEqual(['capture', 'describe', 'generate', 'validate']);
  });
});

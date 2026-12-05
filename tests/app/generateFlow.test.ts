import { describe, expect, it, vi, type Mock } from 'vitest';
import { runGenerate, type GenerateCheckpoint, type GenerateDeps, type GenerateInputs } from '../../src/app/generateFlow';
import type { ProviderError } from '../../src/generation';
import { buildEnhancerText } from '../../src/generation/prompts/buildEnhancerText';
import { buildImagePrompt } from '../../src/generation/prompts/buildImagePrompt';
import { recipeForChannel } from '../../src/generation/prompts/mapRecipes';
import { migrateSavedSetRecord } from '../../src/projects/records/savedSetRecord';
import type { CapturedAtlas, EngineError } from '../../src/projection/engine';
import { resolved } from '../keys/fakeResolveKey';

const callsOf = (fn: unknown): unknown[][] => (fn as Mock).mock.calls;
const KEYS = { gemini: 'gemini-key-0123456789', openai: 'openai-key-0123456789' } as const;
const providerError = (category: ProviderError['category'], retryable: boolean, extra: Partial<ProviderError> = {}): ProviderError => ({ category, retryable, message: category, ...extra });
const engineError = (code: EngineError['code']): EngineError => ({ code, message: `engine ${code}` });

const captured: CapturedAtlas = {
  png: new Blob(['atlas-bytes'], { type: 'image/png' }),
  atlas: { canvas: { width: 1024, height: 1024 }, kind: 'core', cameraIds: ['c0', 'c1'], squarePx: [300, 300], layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] },
  cameras: [{ id: 'c0' }, { id: 'c1' }] as unknown as CapturedAtlas['cameras'],
};
const selection = { selection: { options: {} }, cameras: [], curve: [], diagnostics: {} };
const viewportLook = { scene: {}, enter: () => () => undefined };
const returnedRecord = { blobKey: 'hash', sha256: 'hash', width: 1024, height: 1024, mime: 'image/jpeg' };

const inputs = (patch: Partial<GenerateInputs> = {}): GenerateInputs => ({
  projectId: 'p1',
  prompt: 'weathered steel',
  channel: 'albedo',
  references: [new Blob(['ref'], { type: 'image/png' })],
  provider: 'gemini',
  modelId: 'nano-banana',
  resolutionKey: '1K',
  sizePx: 1024,
  atlasSizePx: 2048,
  atlasRender: 'grey',
  tileBorder: false,
  quality: 'minimal',
  enhancer: { provider: 'openai', modelId: 'gpt-6-luna' },
  enhancerLevel: 'none',
  enhancerImageMaxPx: 1024,
  referenceImageMaxPx: null,
  ...patch,
});

function harness(patch: { engine?: Partial<GenerateDeps['engine']>; store?: Partial<GenerateDeps['store']>; keys?: Partial<GenerateDeps['keys']>; image?: () => Promise<unknown>; enhance?: () => Promise<unknown>; scale?: (image: Blob, maxPx: number) => Promise<unknown>; signal?: AbortSignal } = {}) {
  const log: string[] = [];
  const saved = new Map<string, unknown>();
  const blobs = new Map<string, Blob>();
  const generateCalls: unknown[] = [];
  const enhanceCalls: unknown[] = [];
  const generatorKeys: string[] = [];
  const session = { dispose: vi.fn() };
  const bitmap = { close: vi.fn() };
  const deps = {
    renderer: {} as GenerateDeps['renderer'],
    model: {} as GenerateDeps['model'],
    engine: {
      chooseCameras: vi.fn(() => { log.push('capture'); return { ok: true, value: selection }; }),
      captureAtlas: vi.fn(async () => ({ ok: true, value: captured })),
      validateReturned: vi.fn(async () => { log.push('validate'); return { ok: true, value: returnedRecord }; }),
      createSession: vi.fn(async () => ({ ok: true, value: session })),
      createDefaultLayerValues: () => ({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] }),
      ...patch.engine,
    },
    createImageGenerator: vi.fn(() => ({
      generate: async (request: unknown, ctx: { apiKey: string }) => {
        log.push('generate');
        generateCalls.push(request);
        generatorKeys.push(ctx.apiKey);
        return patch.image ? patch.image() : { ok: true, value: { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), mimeType: 'image/jpeg' } };
      },
    })),
    createPromptEnhancer: vi.fn(() => ({
      enhance: async (request: unknown, ctx: { apiKey: string }) => {
        log.push('enhance');
        enhanceCalls.push({ request, key: ctx.apiKey });
        return patch.enhance ? patch.enhance() : { ok: true, value: 'A scuffed steel plate.' };
      },
    })),
    keys: { ensureUnlocked: vi.fn(async () => ({ ok: true, value: undefined })), resolveKey: async (provider: 'gemini' | 'openai') => resolved(KEYS[provider]), ...patch.keys },
    store: {
      saveSet: vi.fn(async (_projectId: string, set: { id: string }) => { log.push('saveSet'); saved.set(set.id, set); return { ok: true, value: undefined }; }),
      writeBlob: vi.fn(async (_projectId: string, key: string, blob: Blob) => { log.push('writeBlob'); blobs.set(key, blob); return { ok: true, value: undefined }; }),
      deleteSet: vi.fn(async (setId: string) => { log.push('deleteSet'); saved.delete(setId); return { ok: true, value: undefined }; }),
      ...patch.store,
    },
    decodeImage: vi.fn(async () => bitmap),
    scaleImage: vi.fn(patch.scale ?? (async (image: Blob, maxPx: number) => ({ ok: true, value: new Blob([`${image.size}-scaled-to-${maxPx}`], { type: image.type }) }))),
    snapshotLook: vi.fn(() => viewportLook),
    fingerprintImage: vi.fn(async (image: Blob) => `fp:${await image.text()}`),
    waitForPaint: vi.fn(async () => undefined),
    report: vi.fn(),
    onEnhancedPrompt: vi.fn(),
    onEnhancerSnapshot: vi.fn(),
    onAtlasCaptured: vi.fn(),
    onImageReturned: vi.fn(),
    signal: patch.signal ?? new AbortController().signal,
    newId: vi.fn(() => 'set-1'),
    now: () => new Date('2026-10-19T10:00:00.000Z'),
  };
  return { deps: deps as unknown as GenerateDeps, raw: deps, log, saved, blobs, generateCalls, enhanceCalls, generatorKeys, session, bitmap };
}

describe('runGenerate: the order and what each step receives (R7)', () => {
  it('R7 runs capture, enhance, generate, validate, then saves and creates the session', async () => {
    const h = harness();
    const result = await runGenerate(inputs(), h.deps);
    expect(result.ok).toBe(true);
    expect(h.log).toEqual(['capture', 'enhance', 'generate', 'validate', 'saveSet', 'writeBlob']);
    expect(h.raw.report.mock.calls.map((call) => call[0])).toEqual(expect.arrayContaining(['capture', 'enhance', 'generate', 'validate']));
    const order = [...new Set(h.raw.report.mock.calls.map((call) => call[0]))];
    expect(order).toEqual(['capture', 'enhance', 'generate', 'validate']);
  });

  it('engine R69 an albedo set from a single-sheet run is made with the level rule', async () => {
    const h = harness();
    expect((await runGenerate(inputs(), h.deps)).ok).toBe(true);
    expect([...h.saved.values()]).toEqual([expect.objectContaining({ kind: 'albedo', blendRule: 'level' })]);
  });

  it('viewport-layout R35 waits for a painted frame after the set is saved and before the engine builds it', async () => {
    const h = harness();
    h.raw.waitForPaint.mockImplementation(async () => { h.log.push('waitForPaint'); });
    h.raw.engine.createSession = vi.fn(async () => { h.log.push('createSession'); return { ok: true, value: h.session }; }) as never;
    await runGenerate(inputs(), h.deps);
    expect(h.log.slice(-4)).toEqual(['saveSet', 'writeBlob', 'waitForPaint', 'createSession']);
  });

  it('R7 the enhancer gets the user prompt and the atlas; the image model gets the enhanced prompt, the atlas and the references', async () => {
    const h = harness();
    await runGenerate(inputs(), h.deps);
    const recipe = recipeForChannel('albedo');
    expect(h.enhanceCalls[0]).toMatchObject({ request: { model: 'gpt-6-luna', prompt: buildEnhancerText(recipe, 'weathered steel') } });
    expect(h.generateCalls[0]).toMatchObject({ model: 'nano-banana', prompt: buildImagePrompt({ recipe, description: 'A scuffed steel plate.', referenceCount: 1 }), images: [captured.png], resolutionKey: '1K', sizePx: 1024, quality: 'minimal' });
    expect((h.generateCalls[0] as { references: Blob[] }).references).toHaveLength(1);
  });

  it('TestR10_an_atlas_of_bas_relief_views_sends_no_view_marks_note', async () => {
    const relief = { ...captured, cameras: [{ id: 'c0', relief: { planeDistance: 1, shrinkPerUnit: 0.1 } }] as unknown as CapturedAtlas['cameras'] };
    const h = harness({ engine: { captureAtlas: vi.fn(async () => ({ ok: true as const, value: relief })) } });
    await runGenerate(inputs({ references: [] }), h.deps);
    expect((h.generateCalls[0] as { prompt: string }).prompt).toBe(buildImagePrompt({ recipe: recipeForChannel('albedo'), description: 'A scuffed steel plate.', referenceCount: 0, viewsMarked: false }));
  });

  it('R34 the image prompt is built with the number of references the run has, and the stored description is not framed', async () => {
    const h = harness();
    await runGenerate(inputs({ references: [] }), h.deps);
    expect((h.generateCalls[0] as { prompt: string }).prompt).toBe(buildImagePrompt({ recipe: recipeForChannel('albedo'), description: 'A scuffed steel plate.', referenceCount: 0 }));
    expect((h.saved.get('set-1') as Record<string, unknown>)['enhancedPrompt']).toBe('A scuffed steel plate.');
  });

  it('R34 a Retry from the image step builds the prompt again from the first run\'s references and channel', async () => {
    const first = harness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    expect(failed.checkpoint.used).toMatchObject({ channel: 'albedo' });
    const retry = harness();
    await runGenerate(inputs({ references: [], resume: failed.checkpoint }), retry.deps);
    expect((retry.generateCalls[0] as { prompt: string }).prompt).toBe(buildImagePrompt({ recipe: recipeForChannel('albedo'), description: 'A scuffed steel plate.', referenceCount: 1 }));
  });

  it('R35 the enhancer request text and the image prompt are written to the console under their labels, and no key is', async () => {
    const lines: string[] = [];
    const info = vi.spyOn(console, 'info').mockImplementation((...args: unknown[]) => void lines.push(String(args[0])));
    const group = vi.spyOn(console, 'group').mockImplementation(() => undefined);
    const groupEnd = vi.spyOn(console, 'groupEnd').mockImplementation(() => undefined);
    try {
      const h = harness();
      await runGenerate(inputs(), h.deps);
      const recipe = recipeForChannel('albedo');
      expect(group.mock.calls.map((call) => String(call[0]))).toEqual(['%c[generate] enhancer request', '%c[generate] enhancer answer', '%c[generate] image prompt']);
      const written = lines.join('\n\n');
      expect(written).toContain(buildEnhancerText(recipe, 'weathered steel'));
      expect(written).toContain('A scuffed steel plate.');
      expect(written).toContain(buildImagePrompt({ recipe, description: 'A scuffed steel plate.', referenceCount: 1 }));
      expect(written).not.toContain(KEYS.openai);
      expect(written).not.toContain(KEYS.gemini);
    } finally {
      groupEnd.mockRestore();
      group.mockRestore();
      info.mockRestore();
    }
  });

  it('R8 the enhancer request carries the level of the inputs, and null when there is none', async () => {
    const withLevel = harness();
    await runGenerate(inputs(), withLevel.deps);
    expect(withLevel.enhanceCalls[0]).toMatchObject({ request: { level: 'none' } });
    const without = harness();
    await runGenerate(inputs({ enhancerLevel: null }), without.deps);
    expect(without.enhanceCalls[0]).toMatchObject({ request: { level: null } });
  });

  it('R16 the atlas is captured at the atlas size while the image request asks for the output size', async () => {
    const h = harness();
    await runGenerate(inputs({ atlasSizePx: 2048, sizePx: 1024 }), h.deps);
    expect(callsOf(h.raw.engine.captureAtlas)[0]?.[3]).toBe(2048);
    expect(h.generateCalls[0]).toMatchObject({ resolutionKey: '1K', sizePx: 1024 });
  });

  it('R7 the session is built from the saved set', async () => {
    const h = harness();
    const result = await runGenerate(inputs(), h.deps);
    expect(h.raw.engine.createSession).toHaveBeenCalledTimes(1);
    expect(result.ok && result.value.session).toBe(h.session);
  });

  it('R7 the enhancer and the image model each use their own provider', async () => {
    const h = harness();
    await runGenerate(inputs(), h.deps);
    expect(h.raw.createPromptEnhancer).toHaveBeenCalledWith('openai');
    expect(h.raw.createImageGenerator).toHaveBeenCalledWith('gemini');
  });
});

describe('runGenerate: the sizes sent to the providers (R29)', () => {
  const sizeOf = (blob: unknown): number => (blob as Blob).size;

  it('R29 the enhancer gets the atlas scaled to the enhancer size while the image model gets the full atlas', async () => {
    const h = harness();
    await runGenerate(inputs({ enhancerImageMaxPx: 512 }), h.deps);
    const scaled = callsOf(h.raw.scaleImage).find((call) => call[0] === captured.png);
    expect(scaled?.[1]).toBe(512);
    expect((h.enhanceCalls[0] as { request: { image: Blob } }).request.image).not.toBe(captured.png);
    expect(sizeOf((h.enhanceCalls[0] as { request: { image: Blob } }).request.image)).toBe(`${captured.png.size}-scaled-to-512`.length);
    expect((h.generateCalls[0] as { images: Blob[] }).images).toEqual([captured.png]);
  });

  it('R29 each reference is scaled to the reference size', async () => {
    const h = harness();
    const references = [new Blob(['first-ref'], { type: 'image/png' }), new Blob(['second'], { type: 'image/jpeg' })];
    await runGenerate(inputs({ references, referenceImageMaxPx: 512 }), h.deps);
    const sent = (h.generateCalls[0] as { references: Blob[] }).references;
    expect(sent).toHaveLength(2);
    expect(sent.map(sizeOf)).toEqual([`${references[0]!.size}-scaled-to-512`.length, `${references[1]!.size}-scaled-to-512`.length]);
    expect(callsOf(h.raw.scaleImage).filter((call) => references.includes(call[0] as Blob)).map((call) => call[1])).toEqual([512, 512]);
  });

  it('R29 Original (null) sends the references exactly as they are and scales none of them', async () => {
    const h = harness();
    const references = [new Blob(['ref'], { type: 'image/png' })];
    await runGenerate(inputs({ references, referenceImageMaxPx: null }), h.deps);
    expect((h.generateCalls[0] as { references: Blob[] }).references[0]).toBe(references[0]);
    expect(callsOf(h.raw.scaleImage).some((call) => call[0] === references[0])).toBe(false);
  });

  it('R29 a failed atlas scaling fails the Enhancing prompt step with its text and sends no enhancer request', async () => {
    const h = harness({ scale: async () => ({ ok: false, error: 'boom' }) });
    const outcome = await runGenerate(inputs(), h.deps);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.message).toBe('The atlas could not be resized for the enhancer.');
    expect(h.enhanceCalls).toHaveLength(0);
    expect(h.generateCalls).toHaveLength(0);
  });

  it('R29 a failed reference scaling fails the Generating image step with its text and sends no image request', async () => {
    const h = harness({ scale: async (image: Blob) => (image === captured.png ? { ok: true, value: image } : { ok: false, error: 'boom' }) });
    const outcome = await runGenerate(inputs({ referenceImageMaxPx: 512 }), h.deps);
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) expect(outcome.error.message).toBe('A reference image could not be resized.');
    expect(h.enhanceCalls).toHaveLength(1);
    expect(h.generateCalls).toHaveLength(0);
  });

  it('R29 Retry keeps the sizes of the first attempt and does not scale the atlas again once the enhanced prompt exists', async () => {
    const first = harness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runGenerate(inputs({ enhancerImageMaxPx: 512, referenceImageMaxPx: 512 }), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const retry = harness();
    await runGenerate(inputs({ enhancerImageMaxPx: 2048, referenceImageMaxPx: 2048, resume: failed.checkpoint }), retry.deps);
    expect(callsOf(retry.raw.scaleImage).filter((call) => call[0] === captured.png)).toHaveLength(0);
    expect(callsOf(retry.raw.scaleImage).every((call) => call[1] === 512)).toBe(true);
  });
});

describe('runGenerate: aux views the layout dropped (R49)', () => {
  const withDrops = (): ReturnType<typeof harness> => {
    const droppedCapture: CapturedAtlas = {
      ...captured,
      atlas: { ...captured.atlas, cameraIds: ['c0', 'c1', 'a1', 'a2'], squarePx: [300, 300, 150, 150], droppedAuxIds: ['a3', 'a4'] },
      cameras: [{ id: 'c0' }, { id: 'c1' }, { id: 'a1' }, { id: 'a2' }] as unknown as CapturedAtlas['cameras'],
    };
    const picked = { ...selection, selection: { options: {}, auxCameraIds: ['a1', 'a2', 'a3', 'a4'], requiredAuxCount: 4, finalCoveragePct: 91 } };
    return harness({ engine: { chooseCameras: vi.fn(() => ({ ok: true, value: picked })) as never, captureAtlas: vi.fn(async () => ({ ok: true, value: droppedCapture })) as never } });
  };

  it('R49 the saved selection lists only the kept aux views and keeps the coverage reached by selection', async () => {
    const h = withDrops();
    await runGenerate(inputs(), h.deps);
    const set = h.saved.get('set-1') as { selection: { auxCameraIds: string[]; finalCoveragePct: number }; cameras: { id: string }[] };
    expect(set.selection.auxCameraIds).toEqual(['a1', 'a2']);
    for (const id of set.selection.auxCameraIds) expect(set.cameras.map((camera) => camera.id)).toContain(id);
    expect(set.selection.finalCoveragePct).toBe(91);
  });

  it('R49 the outcome names the dropped views so the user can be told', async () => {
    const h = withDrops();
    const result = await runGenerate(inputs(), h.deps);
    expect(result.ok && result.value.droppedAuxIds).toEqual(['a3', 'a4']);
  });

  describe('fill views (R50)', () => {
    // Consistent captures as the layout produces them: the kept cameras in order, one square side each, the dropped ids listed.
    // a1, a2 are required views, a3, a4 are fill views.
    const fullRect = { x: 0, y: 0, w: 1, h: 1 };
    const withCapture = (keptAux: string[], droppedAux: string[]): ReturnType<typeof harness> => {
      const ids = ['c0', 'c1', 'c2', 'c3', 'c4', 'c5', ...keptAux]; // the six core cameras come first, in layer order (custom R26)
      const atlasCapture: CapturedAtlas = {
        ...captured,
        atlas: { ...captured.atlas, cameraIds: ids, squarePx: ids.map(() => 200), droppedAuxIds: droppedAux },
        cameras: ids.map((id, index) => ({ id, role: id.startsWith('a') ? 'aux' : 'core', layerIndex: index, trimRect: fullRect, cropRect: fullRect, imageIndex: 0 })) as unknown as CapturedAtlas['cameras'],
      };
      const picked = { ...selection, selection: { options: {}, auxCameraIds: ['a1', 'a2', 'a3', 'a4'], requiredAuxCount: 2, finalCoveragePct: 91 } };
      return harness({ engine: { chooseCameras: vi.fn(() => ({ ok: true, value: picked })) as never, captureAtlas: vi.fn(async () => ({ ok: true, value: atlasCapture })) as never } });
    };
    type SavedSelection = { selection: { auxCameraIds: string[]; requiredAuxCount: number } };

    it('TestR50_a_required_drop_drops_every_fill_view_and_only_the_required_one_is_reported', async () => {
      const h = withCapture(['a1'], ['a2', 'a3', 'a4']);
      const result = await runGenerate(inputs(), h.deps);
      expect(result.ok && result.value.droppedAuxIds).toEqual(['a2']);
      const set = h.saved.get('set-1') as SavedSelection;
      expect(set.selection.auxCameraIds).toEqual(['a1']);
      expect(set.selection.requiredAuxCount).toBe(1);
    });

    it('TestR50_dropping_only_fill_views_reports_nothing_and_keeps_the_required_count', async () => {
      const h = withCapture(['a1', 'a2', 'a3'], ['a4']);
      const result = await runGenerate(inputs(), h.deps);
      expect(result.ok && result.value.droppedAuxIds).toEqual([]);
      const set = h.saved.get('set-1') as SavedSelection;
      expect(set.selection.auxCameraIds).toEqual(['a1', 'a2', 'a3']);
      expect(set.selection.requiredAuxCount).toBe(2);
    });

    it('TestR50_the_saved_set_reads_back_through_the_store_reader', async () => {
      for (const [kept, dropped] of [[['a1'], ['a2', 'a3', 'a4']], [['a1', 'a2', 'a3'], ['a4']]] as const) {
        const h = withCapture([...kept], [...dropped]);
        await runGenerate(inputs(), h.deps);
        const reloaded = migrateSavedSetRecord(JSON.parse(JSON.stringify({ schemaVersion: 3, projectId: 'p1', ...(h.saved.get('set-1') as object) })));
        expect(reloaded.ok, JSON.stringify(reloaded)).toBe(true);
      }
    });
  });

  it('R49 a run without drops reports none', async () => {
    const result = await runGenerate(inputs(), harness().deps);
    expect(result.ok && result.value.droppedAuxIds).toEqual([]);
  });
});

describe('runGenerate: the stored set (R11, R12)', () => {
  it('R11 saves a new ready set with the returned image under the set\'s own key', async () => {
    const h = harness();
    const result = await runGenerate(inputs(), h.deps);
    expect(result.ok).toBe(true);
    const set = h.saved.get('set-1') as Record<string, unknown>;
    expect(set).toMatchObject({ id: 'set-1', status: 'ready', provider: 'gemini', modelId: 'nano-banana', prompt: 'weathered steel', createdAt: '2026-10-19T10:00:00.000Z' });
    expect(set['images']).toMatchObject([{ blobKey: 'sets/set-1/images/0', sha256: 'hash', width: 1024, mime: 'image/jpeg' }]);
    expect(set['sheetRequests']).toEqual([{ provider: 'gemini', modelId: 'nano-banana', resolutionKey: '1K', quality: 'minimal' }]);
    expect(set['layerValues']).toEqual({ v: [0.5, 0.5, 0.5, 0.5, 0.5, 0.5] });
    expect(h.blobs.has('sets/set-1/images/0')).toBe(true);
    expect(callsOf(h.raw.store.saveSet)[0]?.[0]).toBe('p1');
  });

  it('R11 each run takes a fresh id and never touches an older set', async () => {
    const h = harness();
    h.raw.newId.mockReturnValueOnce('set-1').mockReturnValueOnce('set-2');
    await runGenerate(inputs(), h.deps);
    await runGenerate(inputs(), h.deps);
    expect([...h.saved.keys()]).toEqual(['set-1', 'set-2']);
    expect(h.raw.store.deleteSet).not.toHaveBeenCalled();
  });

  it('R12 the enhanced prompt is stored with the set and reported as soon as it exists', async () => {
    const h = harness();
    h.raw.onEnhancedPrompt.mockImplementation(() => { h.log.push('shown'); });
    await runGenerate(inputs(), h.deps);
    expect((h.saved.get('set-1') as Record<string, unknown>)['enhancedPrompt']).toBe('A scuffed steel plate.');
    expect(h.raw.onEnhancedPrompt).toHaveBeenCalledWith('A scuffed steel plate.');
    expect(h.log.indexOf('shown')).toBeLessThan(h.log.indexOf('generate'));
  });
});

describe('runGenerate: a failing step creates nothing (R9)', () => {
  const noSet = (h: ReturnType<typeof harness>) => {
    expect(h.saved.size).toBe(0);
    expect(h.raw.engine.createSession).not.toHaveBeenCalled();
  };

  it('R9 a capture failure stops at capture with an engine error and no provider call', async () => {
    const h = harness({ engine: { chooseCameras: vi.fn(() => ({ ok: false, error: engineError('out-of-memory') })) as never } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'capture', error: { category: 'engine' }, checkpoint: {} });
    expect(h.log).toEqual([]);
    noSet(h);
  });

  it('R9 an enhancer failure keeps the atlas in the checkpoint and sends no image request', async () => {
    const h = harness({ enhance: async () => ({ ok: false, error: providerError('server', true) }) });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'enhance', error: { category: 'server', retryable: true } });
    expect(!result.ok && result.checkpoint.captured).toBeDefined();
    expect(!result.ok && result.checkpoint.enhancedPrompt).toBeUndefined();
    expect(h.log).not.toContain('generate');
    noSet(h);
  });

  it('R9 an image failure keeps the atlas and the enhanced prompt, and carries the provider details', async () => {
    const h = harness({ image: async () => ({ ok: false, error: providerError('moderation', false, { details: 'Blocked by safety' }) }) });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'generate', error: { category: 'moderation', retryable: false, details: 'Blocked by safety' } });
    expect(!result.ok && result.checkpoint).toMatchObject({ enhancedPrompt: 'A scuffed steel plate.' });
    expect(!result.ok && result.checkpoint.image).toBeUndefined();
    noSet(h);
  });

  it('R9 a validation failure is a retryable validation error that drops the image', async () => {
    const h = harness({ engine: { validateReturned: vi.fn(async () => ({ ok: false, error: engineError('aspect-mismatch') })) as never } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'validate', error: { category: 'validation', retryable: true } });
    expect(!result.ok && result.checkpoint.image).toBeUndefined();
    noSet(h);
  });

  it('R9 a full disk while saving the set is a storage-failed error that keeps the image, and nothing is left', async () => {
    const h = harness({ store: { saveSet: vi.fn(async () => ({ ok: false, error: { code: 'quota-exceeded', message: 'The disk is full.' } })) as never } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'validate', error: { category: 'storage-failed', message: 'The disk is full.' } });
    expect(!result.ok && result.checkpoint.image).toBeDefined();
    expect(h.raw.store.writeBlob).not.toHaveBeenCalled();
    noSet(h);
  });

  it('R9 a full disk while writing the image deletes the set again', async () => {
    const h = harness({ store: { writeBlob: vi.fn(async () => ({ ok: false, error: { code: 'quota-exceeded', message: 'The disk is full.' } })) as never } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed' } });
    expect(h.raw.store.deleteSet).toHaveBeenCalledWith('set-1');
    noSet(h);
  });

  it('R9 a failing session create deletes the saved set, closes the decoded image and keeps the image for Retry', async () => {
    const h = harness({ engine: { createSession: vi.fn(async () => ({ ok: false, error: engineError('out-of-memory') })) as never } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'validate', error: { category: 'engine' } });
    expect(!result.ok && result.checkpoint.image).toBeDefined();
    expect(h.raw.store.deleteSet).toHaveBeenCalledWith('set-1');
    expect(h.bitmap.close).toHaveBeenCalled();
    expect(h.saved.size).toBe(0);
  });

  it('R9 an image that cannot be decoded is a validation error and nothing is saved', async () => {
    const h = harness();
    h.raw.decodeImage.mockRejectedValueOnce(new Error('bad image'));
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'validate', error: { category: 'validation' } });
    expect(h.saved.size).toBe(0);
  });
});

describe('runGenerate: Retry reuses what was produced (R9)', () => {
  it('R9 Retry after an enhancer failure captures nothing again and goes straight to the enhancer', async () => {
    const first = harness({ enhance: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const second = harness();
    const result = await runGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(result.ok).toBe(true);
    expect(second.raw.engine.chooseCameras).not.toHaveBeenCalled();
    expect(second.log.slice(0, 2)).toEqual(['enhance', 'generate']);
  });

  it('R9 Retry after an image failure does not enhance again', async () => {
    const first = harness({ image: async () => ({ ok: false, error: providerError('timeout', true) }) });
    const failed = await runGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const second = harness();
    await runGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(second.log[0]).toBe('generate');
    expect((second.generateCalls[0] as { prompt: string }).prompt).toContain('A scuffed steel plate.');
  });

  it('R10 the captured atlas is handed to the panel once it exists, before the enhancer runs, and again when a Retry reuses it', async () => {
    const first = harness({ enhance: async () => ({ ok: false, error: providerError('timeout', true) }) });
    first.raw.onAtlasCaptured.mockImplementation(() => { first.log.push('atlas shown'); });
    const failed = await runGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    expect(first.raw.onAtlasCaptured).toHaveBeenCalledWith(captured.png);
    expect(first.log.indexOf('atlas shown')).toBeLessThan(first.log.indexOf('enhance'));
    const second = harness();
    await runGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(second.raw.onAtlasCaptured).toHaveBeenCalledWith(captured.png);
  });

  it('R9 R19 Retry uses the prompt and references of the first attempt, not edits made since', async () => {
    const first = harness({ enhance: async () => ({ ok: false, error: providerError('timeout', true) }) });
    const original = inputs();
    const failed = await runGenerate(original, first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const edited = inputs({ prompt: 'edited after the failure', references: [new Blob(['other'])], resume: failed.checkpoint });
    const second = harness();
    const result = await runGenerate(edited, second.deps);
    expect(result.ok).toBe(true);
    expect((second.enhanceCalls[0] as { request: { prompt: string } }).request.prompt).toBe(buildEnhancerText(recipeForChannel('albedo'), 'weathered steel'));
    expect((second.generateCalls[0] as { references: Blob[] }).references).toBe(original.references);
    expect([...second.saved.values()][0]).toMatchObject({ prompt: 'weathered steel' });
  });

  it('R9 Retry after a failed save does not request the image again', async () => {
    const first = harness({ store: { saveSet: vi.fn(async () => ({ ok: false, error: { code: 'quota-exceeded', message: 'full' } })) as never } });
    const failed = await runGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const second = harness();
    const result = await runGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(result.ok).toBe(true);
    expect(second.log).toEqual(['validate', 'saveSet', 'writeBlob']);
    expect(second.generateCalls).toHaveLength(0);
  });

  it('R9 Retry after a validation failure asks for a new image but reuses the enhanced prompt', async () => {
    const first = harness({ engine: { validateReturned: vi.fn(async () => ({ ok: false, error: engineError('aspect-mismatch') })) as never } });
    const failed = await runGenerate(inputs(), first.deps);
    if (failed.ok) throw new Error('expected a failure');
    const second = harness();
    await runGenerate(inputs({ resume: failed.checkpoint }), second.deps);
    expect(second.log.slice(0, 2)).toEqual(['generate', 'validate']);
    expect(second.enhanceCalls).toHaveLength(0);
  });

  it('R9 a resumed run also reports the earlier steps\' product so the log row has the enhanced prompt again', async () => {
    const checkpoint: GenerateCheckpoint = { captured: { atlas: captured, selection: selection as never }, enhancedPrompt: 'Kept.' };
    const h = harness();
    await runGenerate(inputs({ resume: checkpoint }), h.deps);
    expect(h.raw.onEnhancedPrompt).toHaveBeenCalledWith('Kept.');
  });

  it('R25 the image is reported as soon as the model returned it, before validation, so a failed validation still has it in the log', async () => {
    const h = harness();
    h.raw.onImageReturned.mockImplementation(() => { h.log.push('image shown'); });
    await runGenerate(inputs(), h.deps);
    expect(h.log.indexOf('image shown')).toBe(h.log.indexOf('generate') + 1);
    expect(h.log.indexOf('image shown')).toBeLessThan(h.log.indexOf('validate'));
    expect(h.raw.onImageReturned).toHaveBeenCalledTimes(1);
    expect(h.raw.onImageReturned.mock.calls[0]?.[0]).toMatchObject({ mimeType: 'image/jpeg' });
  });

  it('R25 a Retry that reuses the image reports it again, and a failure before the image reports none', async () => {
    const image = { blob: new Blob(['kept']), mimeType: 'image/png' };
    const checkpoint: GenerateCheckpoint = { captured: { atlas: captured, selection: selection as never }, enhancedPrompt: 'Kept.', image };
    const h = harness();
    await runGenerate(inputs({ resume: checkpoint }), h.deps);
    expect(h.raw.onImageReturned).toHaveBeenCalledWith(image);
    const failing = harness({ image: async () => ({ ok: false, error: { category: 'server', retryable: true, message: 'x' } }) });
    await runGenerate(inputs(), failing.deps);
    expect(failing.raw.onImageReturned).not.toHaveBeenCalled();
  });
});

describe('runGenerate: Cancel (R10)', () => {
  it('R10 an already aborted signal ends as aborted with no step run and nothing saved', async () => {
    const controller = new AbortController();
    controller.abort();
    const h = harness({ signal: controller.signal });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(h.log).toEqual([]);
    expect(h.saved.size).toBe(0);
  });

  it('R10 an abort during the enhancer ends the run before the image request', async () => {
    const controller = new AbortController();
    const h = harness({ signal: controller.signal, enhance: async () => { controller.abort(); return { ok: false, error: providerError('aborted', false) }; } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'enhance', error: { category: 'aborted' } });
    expect(h.log).not.toContain('generate');
  });

  it('R10 an abort that arrives after the image saves nothing', async () => {
    const controller = new AbortController();
    const h = harness({
      signal: controller.signal,
      image: async () => { controller.abort(); return { ok: true, value: { blob: new Blob(['jpeg'], { type: 'image/jpeg' }), mimeType: 'image/jpeg' } }; },
    });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(h.saved.size).toBe(0);
    expect(h.raw.engine.createSession).not.toHaveBeenCalled();
  });

  it('R10 an abort during the capture is reported as aborted', async () => {
    const h = harness({ engine: { chooseCameras: vi.fn(() => ({ ok: false, error: engineError('aborted') })) as never } });
    expect(await runGenerate(inputs(), h.deps)).toMatchObject({ ok: false, step: 'capture', error: { category: 'aborted' } });
  });

  it('R10 the run\'s signal reaches the engine hooks', async () => {
    const h = harness();
    await runGenerate(inputs(), h.deps);
    expect(callsOf(h.raw.engine.chooseCameras)[0]?.[3]).toMatchObject({ signal: h.raw.signal });
  });
});

describe('runGenerate: keys (R14)', () => {
  it('R14 asks to unlock once and reads each provider\'s key at call time', async () => {
    const h = harness();
    await runGenerate(inputs(), h.deps);
    expect(h.raw.keys.ensureUnlocked).toHaveBeenCalledTimes(1);
    expect(h.enhanceCalls[0]).toMatchObject({ key: KEYS.openai });
    expect(h.generatorKeys).toEqual([KEYS.gemini]);
  });

  it('R14 a cancelled password prompt ends as aborted and sends no request', async () => {
    const h = harness({ keys: { ensureUnlocked: vi.fn(async () => ({ ok: false, error: { code: 'password-cancelled', message: 'No password was entered.' } })) as never } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(h.log).toEqual([]);
  });

  it('R14 a wrong password is a retryable auth error and sends no request', async () => {
    const h = harness({ keys: { ensureUnlocked: vi.fn(async () => ({ ok: false, error: { code: 'wrong-password', message: 'That password is not right.' } })) as never } });
    expect(await runGenerate(inputs(), h.deps)).toMatchObject({ ok: false, error: { category: 'auth', retryable: true, message: 'That password is not right.' } });
    expect(h.log).toEqual([]);
  });

  it('R14 a missing key is a non-retryable auth error that names the provider', async () => {
    const h = harness({ keys: { resolveKey: async (provider: 'gemini' | 'openai') => resolved(provider === 'gemini' ? null : KEYS.openai) } });
    const result = await runGenerate(inputs(), h.deps);
    expect(result).toMatchObject({ ok: false, step: 'generate', error: { category: 'auth', retryable: false } });
    expect(!result.ok && result.error.message).toContain('Gemini');
  });

  it('R14 no key reaches the saved set or an error', async () => {
    const ok = harness();
    await runGenerate(inputs(), ok.deps);
    expect(JSON.stringify(ok.saved.get('set-1'))).not.toContain('key-0123456789');
    const bad = harness({ image: async () => ({ ok: false, error: providerError('server', true, { details: 'busy' }) }) });
    const failed = await runGenerate(inputs(), bad.deps);
    expect(JSON.stringify(failed)).not.toContain('key-0123456789');
  });
});

describe('runGenerate: the atlas render (R37, R39)', () => {
  it('R37 the grey render captures with the grey style and the view marks', async () => {
    const h = harness();
    await runGenerate(inputs({ atlasRender: 'grey' }), h.deps);
    expect(callsOf(h.raw.engine.captureAtlas)[0]?.[5]).toEqual({ style: { kind: 'grey' }, viewMarks: true });
    expect(h.raw.snapshotLook).not.toHaveBeenCalled();
  });

  it('R37 the wireframe render asks the engine for the wireframe style and takes no look', async () => {
    const h = harness();
    await runGenerate(inputs({ atlasRender: 'wireframe' }), h.deps);
    expect(callsOf(h.raw.engine.captureAtlas)[0]?.[5]).toEqual({ style: { kind: 'wireframe' }, viewMarks: true });
    expect(h.raw.snapshotLook).not.toHaveBeenCalled();
  });

  it('R40 a run asks the engine for the tile border when it is on, with the chosen render, and not when it is off', async () => {
    const on = harness();
    await runGenerate(inputs({ atlasRender: 'wireframe', tileBorder: true }), on.deps);
    expect(callsOf(on.raw.engine.captureAtlas)[0]?.[5]).toEqual({ style: { kind: 'wireframe' }, tileBorder: true, viewMarks: true });
    const off = harness();
    await runGenerate(inputs({ atlasRender: 'wireframe', tileBorder: false }), off.deps);
    expect(callsOf(off.raw.engine.captureAtlas)[0]?.[5]).toEqual({ style: { kind: 'wireframe' }, viewMarks: true });
  });

  it('R37 the viewport render captures with the viewport look', async () => {
    const h = harness();
    await runGenerate(inputs({ atlasRender: 'viewport' }), h.deps);
    expect(callsOf(h.raw.engine.captureAtlas)[0]?.[5]).toEqual({ style: { kind: 'look', look: viewportLook }, viewMarks: true });
  });

  it('R39 the enhancer request carries the focus of the run\'s render', async () => {
    const grey = harness();
    await runGenerate(inputs({ atlasRender: 'grey' }), grey.deps);
    expect((grey.enhanceCalls[0] as { request: { prompt: string } }).request.prompt).toBe(buildEnhancerText(recipeForChannel('albedo', 'grey'), 'weathered steel'));
    const viewport = harness();
    await runGenerate(inputs({ atlasRender: 'viewport' }), viewport.deps);
    expect((viewport.enhanceCalls[0] as { request: { prompt: string } }).request.prompt).toBe(buildEnhancerText(recipeForChannel('albedo', 'viewport'), 'weathered steel'));
  });

  it('R37 a Retry keeps the render of the first attempt, whatever the new inputs say', async () => {
    const first = harness({ enhance: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runGenerate(inputs({ atlasRender: 'viewport' }), first.deps);
    expect(failed.ok).toBe(false);
    const checkpoint = (failed as { checkpoint: GenerateCheckpoint }).checkpoint;
    expect(checkpoint.used?.atlasRender).toBe('viewport');
    const retry = harness();
    await runGenerate(inputs({ atlasRender: 'grey', resume: checkpoint }), retry.deps);
    expect((retry.enhanceCalls[0] as { request: { prompt: string } }).request.prompt).toBe(buildEnhancerText(recipeForChannel('albedo', 'viewport'), 'weathered steel'));
  });
});

describe('runGenerate: reusing the enhanced prompt (R41)', () => {
  const snapshotOf = async (patch: Partial<GenerateInputs> = {}, harnessPatch: Parameters<typeof harness>[0] = {}) => {
    const first = harness(harnessPatch);
    const outcome = await runGenerate(inputs(patch), first.deps);
    const reported = callsOf(first.raw.onEnhancerSnapshot);
    return { first, outcome, snapshot: reported[0]?.[0] as GenerateInputs['enhancerSnapshot'] };
  };

  it('R41 the enhancer answer is reported as a snapshot with the key, the fingerprint of the scaled atlas and the answer', async () => {
    const { first, snapshot } = await snapshotOf();
    expect(callsOf(first.raw.onEnhancerSnapshot)).toHaveLength(1);
    expect(snapshot).toMatchObject({
      key: { provider: 'openai', modelId: 'gpt-6-luna', level: 'none', text: buildEnhancerText(recipeForChannel('albedo', 'grey'), 'weathered steel'), atlasSizePx: 2048, atlasRender: 'grey', tileBorder: false },
      atlasFingerprint: 'fp:11-scaled-to-1024',
      enhancedPrompt: 'A scuffed steel plate.',
    });
  });

  it('R41 a snapshot is reported also when the image step fails afterwards', async () => {
    const { outcome, snapshot } = await snapshotOf({}, { image: async () => ({ ok: false, error: providerError('server', true) }) });
    expect(outcome.ok).toBe(false);
    expect(snapshot?.enhancedPrompt).toBe('A scuffed steel plate.');
  });

  it('R41 an equal snapshot skips the enhancer: the answer reaches the image model, the set and the run log, and no new snapshot is reported', async () => {
    const { snapshot } = await snapshotOf();
    const second = harness();
    const outcome = await runGenerate(inputs({ enhancerSnapshot: { ...snapshot!, enhancedPrompt: 'Kept from the first run.' } }), second.deps);
    expect(outcome.ok).toBe(true);
    expect(second.enhanceCalls).toHaveLength(0);
    expect(second.log).toEqual(['capture', 'generate', 'validate', 'saveSet', 'writeBlob']);
    expect(callsOf(second.raw.onEnhancedPrompt)).toEqual([['Kept from the first run.']]);
    expect(callsOf(second.raw.onEnhancerSnapshot)).toHaveLength(0);
    expect((second.generateCalls[0] as { prompt: string }).prompt).toBe(buildImagePrompt({ recipe: recipeForChannel('albedo'), description: 'Kept from the first run.', referenceCount: 1 }));
    expect((second.saved.get('set-1') as Record<string, unknown>)['enhancedPrompt']).toBe('Kept from the first run.');
    expect(new Set(callsOf(second.raw.report).map((call) => call[0]))).toContain('enhance');
  });

  it('R41 changing only the image model, quality, size or references still skips the enhancer', async () => {
    const { snapshot } = await snapshotOf();
    const second = harness();
    await runGenerate(inputs({ provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '2K', sizePx: 2048, quality: 'high', references: [], enhancerSnapshot: snapshot! }), second.deps);
    expect(second.enhanceCalls).toHaveLength(0);
  });

  it.each([
    ['the prompt', { prompt: 'rusty steel' }],
    ['the enhancer model', { enhancer: { provider: 'gemini' as const, modelId: 'gemini-3.8-flash' } }],
    ['the enhancer level', { enhancerLevel: 'low' }],
    ['the atlas size', { atlasSizePx: 1024 }],
    ['the atlas render', { atlasRender: 'depth' as const }],
    ['the tile border', { tileBorder: true }],
  ])('R41 a different %s calls the enhancer and replaces the snapshot', async (_name, patch) => {
    const { snapshot } = await snapshotOf();
    const second = harness({ enhance: async () => ({ ok: true, value: 'A fresh answer.' }) });
    await runGenerate(inputs({ ...patch, enhancerSnapshot: snapshot! }), second.deps);
    expect(second.enhanceCalls).toHaveLength(1);
    const reported = callsOf(second.raw.onEnhancerSnapshot);
    expect(reported).toHaveLength(1);
    expect((reported[0]?.[0] as NonNullable<GenerateInputs['enhancerSnapshot']>).enhancedPrompt).toBe('A fresh answer.');
  });

  it('R41 an atlas that looks different (another fingerprint) or a different size cap calls the enhancer', async () => {
    const { snapshot } = await snapshotOf();
    const otherLook = harness({ scale: async () => ({ ok: true, value: new Blob(['another-picture']) }) });
    await runGenerate(inputs({ enhancerSnapshot: snapshot! }), otherLook.deps);
    expect(otherLook.enhanceCalls).toHaveLength(1);
    const otherCap = harness();
    await runGenerate(inputs({ enhancerImageMaxPx: 512, enhancerSnapshot: snapshot! }), otherCap.deps);
    expect(otherCap.enhanceCalls).toHaveLength(1);
  });

  it('R41 a Retry that has the enhanced prompt in its checkpoint calls no enhancer, reports no snapshot, and ignores a snapshot that differs', async () => {
    const first = harness({ image: async () => ({ ok: false, error: providerError('server', true) }) });
    const failed = await runGenerate(inputs(), first.deps);
    const checkpoint = (failed as { checkpoint: GenerateCheckpoint }).checkpoint;
    const { snapshot } = await snapshotOf({ prompt: 'something else' });
    const retry = harness();
    const outcome = await runGenerate(inputs({ enhancerSnapshot: snapshot!, resume: checkpoint }), retry.deps);
    expect(outcome.ok).toBe(true);
    expect(retry.enhanceCalls).toHaveLength(0);
    expect(callsOf(retry.raw.onEnhancerSnapshot)).toHaveLength(0);
    expect((retry.saved.get('set-1') as Record<string, unknown>)['enhancedPrompt']).toBe('A scuffed steel plate.');
  });

  it('R41 a missing enhancer key still fails the run before any reuse', async () => {
    const { snapshot } = await snapshotOf();
    const second = harness({ keys: { resolveKey: async () => resolved(null) } });
    const outcome = await runGenerate(inputs({ enhancerSnapshot: snapshot! }), second.deps);
    expect(outcome.ok).toBe(false);
    expect(second.enhanceCalls).toHaveLength(0);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { runNormalAction, type NormalActionDeps } from '../../../src/app/generate/runNormalAction';
import type { NormalOutcome, NormalRunDeps, NormalRunInputs } from '../../../src/app/generate/runNormalGenerate';
import { findKnownModel } from '../../../src/generation/catalog/knownModels';
import { createGenerateStore } from '../../../src/generation/generateStore';
import { buildNormalPrompt } from '../../../src/generation/normal/detailLevels';
import { createRunLogStore } from '../../../src/generation/runLogStore';
import { MATERIALS } from './normalRunFakes';

const SAVED_NOT_APPLIED = 'The normal map was saved but could not be applied. Apply it from the Materials tab.';

function setup(outcome: NormalOutcome | ((deps: NormalRunDeps, inputs: NormalRunInputs) => Promise<NormalOutcome>), extra: Partial<NormalActionDeps> = {}, prepare: (panel: ReturnType<typeof createGenerateStore>) => void = () => undefined) {
  const panel = createGenerateStore();
  const model = findKnownModel('openai', 'gpt-image-2.5-sunburst')!;
  panel.getState().setMaxTextureSize(8192);
  panel.getState().setCatalog({ gemini: [], openai: [model], openrouter: [] });
  panel.getState().setHasKey('openai', true);
  panel.getState().selectModel('openai', 'gpt-image-2.5-sunburst');
  panel.getState().setSceneState({ hasModel: true, hasUvs: true, albedoInForce: { kind: 'picture', id: 'a' }, sourceIsSquare: true });
  panel.getState().setChannel('normal');
  panel.getState().setNormalDetail(3);
  prepare(panel);
  const log = createRunLogStore();
  const seen: NormalRunInputs[] = [];
  const run = vi.fn(async (inputs: NormalRunInputs, deps: NormalRunDeps) => {
    seen.push(inputs);
    return typeof outcome === 'function' ? outcome(deps, inputs) : outcome;
  });
  const onPicturesChanged = vi.fn();
  const deps: NormalActionDeps = {
    panel,
    run,
    runDeps: { store: {} as never, keys: {} as never, createImageGenerator: (() => ({})) as never, engine: {} as never, pixels: {} as never },
    materials: MATERIALS,
    signal: new AbortController().signal,
    isCurrentRun: () => true,
    log: log.getState(),
    makePreview: async (blob) => new Blob([`preview-of-${await blob.text()}`]),
    onPicturesChanged,
    now: () => 1_000,
    ...extra,
  };
  return { panel, log, run, seen, deps, onPicturesChanged };
}

const done = (applied = true): NormalOutcome => ({ ok: true, value: { pictureId: 'n1', applied } });

describe('runNormalAction (normal-map R10 to R12)', () => {
  it('normal-map R7 runs with the panel\'s model, resolution, quality and Detail, the model\'s canvases and every material', async () => {
    const h = setup(done());
    await runNormalAction('p1', h.deps);
    expect(h.seen[0]).toMatchObject({ projectId: 'p1', detail: 3, provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey: '1K', sizePx: 1024, quality: 'low', materials: MATERIALS });
    expect(h.seen[0]!.canvases).toBeDefined();
  });

  it('normal-map R11 a finished run clears the panel, ends the row as done and tells the project its pictures changed', async () => {
    const h = setup(done());
    const retry = await runNormalAction('p1', h.deps);
    expect(retry).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null, notice: null });
    expect(h.log.getState().records[0]!.outcome).toBe('done');
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(1);
  });

  it('normal-map R10 a picture stored but not applied shows the exact message and still counts as a finished run', async () => {
    const h = setup(done(false));
    await runNormalAction('p1', h.deps);
    expect(h.panel.getState().notice).toBe(SAVED_NOT_APPLIED);
    expect(h.panel.getState().status).toBe('idle');
    expect(h.log.getState().records[0]!.outcome).toBe('done');
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(1);
  });

  it('normal-map R11 the run shows a running panel while it works', async () => {
    let seenStatus = '';
    const h = setup(async () => {
      seenStatus = h.panel.getState().status;
      return done();
    });
    await runNormalAction('p1', h.deps);
    expect(seenStatus).toBe('running');
  });

  it('normal-map R12 the row has the model, Detail, quality, the prompt sent, the sheet sent, the height map returned and the normal map made, and no enhanced prompt', async () => {
    const h = setup(async (deps) => {
      deps.onSourceRead(new Blob(['sent']));
      deps.onImageReturned({ blob: new Blob(['back']), mimeType: 'image/png' });
      deps.onNormalMade(new Blob(['normal']));
      return done();
    });
    await runNormalAction('p1', h.deps);
    const row = h.log.getState().records[0]!;
    expect(row).toMatchObject({ projectId: 'p1', modelLabel: expect.stringContaining('Sunburst'), prompt: buildNormalPrompt(3), normal: { detail: 3, quality: 'low' }, enhancedPrompt: null, outcome: 'done' });
    expect(await row.atlas!.text()).toBe('preview-of-sent');
    expect(await row.imagePreview!.text()).toBe('preview-of-back');
    expect(await row.normal!.made!.text()).toBe('preview-of-normal');
  });

  it('normal-map R12 the sheet, the height map and the normal map are each previewed at most 1024 px', async () => {
    const sides: number[] = [];
    const h = setup(async (deps) => {
      deps.onSourceRead(new Blob(['sent']));
      deps.onImageReturned({ blob: new Blob(['back']), mimeType: 'image/png' });
      deps.onNormalMade(new Blob(['normal']));
      return done();
    }, { makePreview: async (blob, maxSide) => { sides.push(maxSide); return blob; } });
    await runNormalAction('p1', h.deps);
    expect(sides).toHaveLength(3);
    for (const side of sides) expect(side).toBeLessThanOrEqual(1024);
  });

  it('normal-map R11 a failed run fails the panel with the error, ends the row as failed and keeps what Retry needs', async () => {
    const h = setup({ ok: false, error: { category: 'rate-limit', retryable: true, message: 'Too many requests.' } });
    const retry = await runNormalAction('p1', h.deps);
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: { message: 'Too many requests.' } });
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'failed', errorMessage: 'Too many requests.' });
    expect(retry).toEqual({ logId: h.log.getState().records[0]!.id });
    expect(h.onPicturesChanged).not.toHaveBeenCalled();
  });

  it('normal-map R11 Retry repeats the call on the same row', async () => {
    const h = setup({ ok: false, error: { category: 'rate-limit', retryable: true, message: 'Too many requests.' } });
    const first = await runNormalAction('p1', h.deps);
    const second = setup(done(), { log: h.log.getState(), resume: first! });
    await runNormalAction('p1', { ...second.deps, log: h.log.getState(), panel: h.panel });
    expect(h.log.getState().records).toHaveLength(1);
    expect(h.log.getState().records[0]!.outcome).toBe('done');
    expect(h.panel.getState().status).toBe('idle');
  });

  it('normal-map R11 Retry after the panel was changed shows on the same row the Detail, quality and prompt that attempt sends', async () => {
    const h = setup({ ok: false, error: { category: 'rate-limit', retryable: true, message: 'Too many requests.' } });
    const first = await runNormalAction('p1', h.deps);
    expect(h.log.getState().records[0]).toMatchObject({ normal: { detail: 3, quality: 'low' }, prompt: buildNormalPrompt(3) });
    h.panel.getState().setNormalDetail(1);
    h.panel.getState().setQuality('medium');
    await runNormalAction('p1', { ...h.deps, run: vi.fn(async () => done()), resume: first! });
    expect(h.log.getState().records).toHaveLength(1);
    expect(h.log.getState().records[0]).toMatchObject({ outcome: 'done', normal: { detail: 1, quality: 'medium' }, prompt: buildNormalPrompt(1) });
  });

  it('normal-map R11 Cancel ends the row as cancelled, clears the panel and shows no error', async () => {
    const h = setup({ ok: false, error: { category: 'aborted', retryable: false, message: 'Cancelled.' } });
    const retry = await runNormalAction('p1', h.deps);
    expect(retry).toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'idle', error: null });
    expect(h.log.getState().records[0]!.outcome).toBe('cancelled');
  });

  it('normal-map R11 after Cancel a picture that arrives late is kept nowhere', async () => {
    const controller = new AbortController();
    const h = setup(async (deps) => {
      controller.abort();
      deps.onSourceRead(new Blob(['sent']));
      deps.onImageReturned({ blob: new Blob(['late']), mimeType: 'image/png' });
      deps.onNormalMade(new Blob(['late-normal']));
      return { ok: false, error: { category: 'aborted', retryable: false, message: 'Cancelled.' } };
    }, { signal: controller.signal });
    await runNormalAction('p1', h.deps);
    expect(h.log.getState().records[0]).toMatchObject({ atlas: null, imagePreview: null, outcome: 'cancelled' });
    expect(h.log.getState().records[0]!.normal!.made ?? null).toBeNull();
  });

  it('normal-map R11 an unexpected throw fails the panel and the row instead of rejecting', async () => {
    const h = setup(async () => {
      throw new Error('boom');
    });
    await expect(runNormalAction('p1', h.deps)).resolves.toBeNull();
    expect(h.panel.getState()).toMatchObject({ status: 'failed', error: { message: 'boom' } });
    expect(h.log.getState().records[0]!.outcome).toBe('failed');
  });

  it('normal-map R11 a project that was left meanwhile gets no panel change from the run', async () => {
    const h = setup(done(false), { isCurrentRun: () => false });
    await runNormalAction('p1', h.deps);
    expect(h.panel.getState().notice).toBeNull();
    expect(h.log.getState().records[0]!.outcome).toBe('done');
    expect(h.onPicturesChanged).toHaveBeenCalledTimes(1); // the picture is stored all the same
  });

  it('normal-map R4 does nothing when the button would be disabled (no key for the model)', async () => {
    const h = setup(done(), {}, (panel) => panel.getState().setHasKey('openai', false));
    await runNormalAction('p1', h.deps);
    expect(h.run).not.toHaveBeenCalled();
    expect(h.log.getState().records).toHaveLength(0);
  });

  it('normal-map R4 does nothing unless the panel\'s channel is Normal', async () => {
    const h = setup(done(), {}, (panel) => panel.getState().setChannel('albedo'));
    await runNormalAction('p1', h.deps);
    expect(h.run).not.toHaveBeenCalled();
  });
});

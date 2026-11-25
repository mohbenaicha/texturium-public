import { describe, expect, it, vi } from 'vitest';
import { runNormalGenerate } from '../../../src/app/generate/runNormalGenerate';
import { buildNormalPrompt } from '../../../src/generation/normal/detailLevels';
import { resolved } from '../../keys/fakeResolveKey';
import { makeInputs, setupNormalRun, SOURCE, SOURCE_SIDE, TOO_MANY } from './normalRunFakes';

const tick = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe('runNormalGenerate (normal-map R7 to R12)', () => {
  it('normal-map R7 makes one provider call with the upright sheet as the only image, no references and the height prompt', async () => {
    const run = setupNormalRun();
    const result = await runNormalGenerate(makeInputs({ detail: 3, quality: 'low' }), run.deps);
    expect(result.ok).toBe(true);
    expect(run.generate).toHaveBeenCalledTimes(1);
    const request = run.requests[0]!;
    expect(request.images).toHaveLength(1);
    expect(await request.images[0]!.text()).toBe('encoded-1'); // the first picture encoded is the sheet, never the source albedo
    expect(request.references).toEqual([]);
    expect(request.prompt).toBe(buildNormalPrompt(3));
    expect(request).toMatchObject({ model: 'gpt-image-2.5-sunburst', resolutionKey: '1K', sizePx: 1024, quality: 'low' });
  });

  it('normal-map R7 builds the sheet from the source albedo at its own side and the model\'s mesh', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.prepared).toHaveLength(1);
    expect(run.prepared[0]!.source.side).toBe(SOURCE_SIDE);
    expect(run.prepared[0]!.mesh.indices.length).toBe(6);
    expect(run.decodes[0]).toEqual({ name: 'source-albedo', side: SOURCE_SIDE });
  });

  it('normal-map R7 takes no snapshot, calls no engine capture or enhancer and creates no set (the deps offer none)', async () => {
    const run = setupNormalRun();
    expect(Object.keys(run.deps.engine)).toEqual(['validateReturned']);
    expect(Object.keys(run.deps.store).sort()).toEqual(['applyPicture', 'attachNormalRecipe', 'deletePictures', 'loadProject', 'readBlob', 'saveGeneratedPicture']);
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.generate).toHaveBeenCalledTimes(1);
  });

  it('normal-map R7 asks for the square canvas of the model at the chosen resolution', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.requests[0]!.canvas).toEqual({ width: 1024, height: 1024 });
  });

  it('normal-map R8 refuses a non-square source before any call, with the exact message', async () => {
    const run = setupNormalRun({ source: { ...SOURCE, width: 1024, height: 512 } });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { message: 'Normal maps need a square albedo picture.' } });
    expect(run.generate).not.toHaveBeenCalled();
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
  });

  it('normal-map R8 refuses a model with no square canvas at that resolution, before any call', async () => {
    const run = setupNormalRun();
    const result = await runNormalGenerate(makeInputs({ canvases: { kind: 'list', byResolution: { '1K': [{ width: 1536, height: 1024 }] } } }), run.deps);
    expect(result).toMatchObject({ ok: false, error: { message: 'This image model offers no square image size. Choose another.' } });
    expect(run.generate).not.toHaveBeenCalled();
    const unlisted = await runNormalGenerate(makeInputs({ resolutionKey: '4K' }), setupNormalRun().deps);
    expect(unlisted).toMatchObject({ ok: false, error: { message: 'This image model offers no square image size. Choose another.' } });
  });

  it('normal-map R8 refuses when no one generated albedo covers every material, before any call', async () => {
    const run = setupNormalRun({ source: null });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { message: 'Bake or apply one albedo to the whole model first.' } });
    expect(run.generate).not.toHaveBeenCalled();
  });

  it('normal-map R8 a model with no UV layout is refused before any call', async () => {
    const run = setupNormalRun({ mesh: null });
    expect(await runNormalGenerate(makeInputs(), run.deps)).toMatchObject({ ok: false, error: { category: 'validation', message: 'The model has no UV layout to read the islands from.' } });
    expect(run.generate).not.toHaveBeenCalled();
  });

  it('normal-map R15 an albedo with no baked area is refused with the exact message before any call', async () => {
    const run = setupNormalRun({ baked: false });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toEqual({ ok: false, error: { category: 'validation', retryable: false, message: 'The albedo has no baked area to read relief from.' } });
    expect(run.generate).not.toHaveBeenCalled();
    expect(run.deps.keys.resolveKey).not.toHaveBeenCalled();
    expect(run.sent).toEqual([]);
  });

  it('normal-map R17 islands that do not fit the sheet are refused with the exact message before any call', async () => {
    const run = setupNormalRun({ mesh: TOO_MANY });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toEqual({ ok: false, error: { category: 'validation', retryable: false, message: 'The islands do not fit one sheet.' } });
    expect(run.generate).not.toHaveBeenCalled();
  });

  it('normal-map R9 a file that cannot be read as an image stores nothing and fails with the returned-image message', async () => {
    const run = setupNormalRun({ returnedSize: 'unreadable' });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'validation', retryable: true, message: 'The returned file is not a readable image.' } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(run.applyPicture).not.toHaveBeenCalled();
  });

  it('normal-map R9 an image 8% off square stores nothing; one 0.5% off is accepted', async () => {
    const wrong = setupNormalRun({ returnedSize: { width: 1024, height: 944 } });
    const refused = await runNormalGenerate(makeInputs(), wrong.deps);
    expect(refused).toMatchObject({ ok: false, error: { category: 'validation', retryable: true } });
    expect(wrong.saveGeneratedPicture).not.toHaveBeenCalled();
    const near = setupNormalRun({ returnedSize: { width: 1024, height: 1019 } });
    expect((await runNormalGenerate(makeInputs(), near.deps)).ok).toBe(true);
  });

  it('normal-map R9 reads the answer at the sheet\'s side, whatever size the model returned', async () => {
    const run = setupNormalRun({ returnedSize: { width: 1536, height: 1536 } });
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.decodes.find((d) => d.name === 'returned-height')).toEqual({ name: 'returned-height', side: SOURCE_SIDE });
    expect(run.saveGeneratedPicture).toHaveBeenCalledWith('p1', expect.any(Blob), expect.objectContaining({ width: SOURCE_SIDE, height: SOURCE_SIDE }));
  });

  it('normal-map R10 stores a normal picture at the source side with its origin and applies it to every material', async () => {
    const run = setupNormalRun();
    const result = await runNormalGenerate(makeInputs({ detail: 4, modelId: 'gpt-image-2.5-sunburst' }), run.deps);
    expect(result).toEqual({ ok: true, value: { pictureId: 'normal-1', applied: true } });
    expect(run.saveGeneratedPicture).toHaveBeenCalledTimes(1);
    expect(run.saveGeneratedPicture).toHaveBeenCalledWith('p1', expect.any(Blob), {
      channel: 'normal',
      width: SOURCE_SIDE,
      height: SOURCE_SIDE,
      origin: { kind: 'generate', channel: 'normal', sourcePictureId: 'albedo-1', detail: 4, modelId: 'gpt-image-2.5-sunburst' },
    });
    expect(run.applyPicture).toHaveBeenCalledWith('p1', 'normal-1', [{ materialIndex: 0, materialName: 'Body' }, { materialIndex: 1, materialName: 'Trim' }]);
  });

  it('normal-map R10 stores the normal map, not the sheet or the height map, and saves before it applies', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    const saved = run.saveGeneratedPicture.mock.calls[0]![1];
    expect(await saved.text()).toBe('encoded-3'); // the third picture encoded: the sheet was the first, the base normals the second (normal-reauthor R17) and the height map is only read
    expect(run.saveGeneratedPicture.mock.invocationCallOrder[0]).toBeLessThan(run.applyPicture.mock.invocationCallOrder[0]!);
  });

  it('normal-map R10 a picture that is stored but cannot be applied is kept and reported as not applied', async () => {
    const run = setupNormalRun({ applyFails: true });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toEqual({ ok: true, value: { pictureId: 'normal-1', applied: false } });
  });

  it('normal-map R10 a failed store call fails the run as a storage failure and applies nothing', async () => {
    const run = setupNormalRun({ saveFails: true });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'The disk is not available.' } });
    expect(run.applyPicture).not.toHaveBeenCalled();
  });

  it('normal-map R11 reports prepare, generate and derive in order', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.reports).toEqual([['prepare', 0], ['generate', 0], ['derive', 0]]);
  });

  it('normal-map R12 offers the sheet sent, the height map returned and the normal map made to the run log', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    expect(await Promise.all(run.sent.map((b) => b.text()))).toEqual(['encoded-1']);
    expect(await Promise.all(run.returned.map((b) => b.text()))).toEqual(['returned-height']);
    expect(await Promise.all(run.made.map((b) => b.text()))).toEqual(['encoded-3']); // the picture that is stored: the base is the second encoding (normal-reauthor R17)
  });

  it('normal-map R11 Cancel during the provider call drops the late result: nothing is stored or applied', async () => {
    const controller = new AbortController();
    const run = setupNormalRun({ answer: 'wait', signal: controller.signal });
    const pending = runNormalGenerate(makeInputs(), run.deps);
    await tick();
    controller.abort();
    run.release();
    const result = await pending;
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(run.applyPicture).not.toHaveBeenCalled();
    expect(run.returned).toEqual([]);
    expect(run.work.finish).not.toHaveBeenCalled();
  });

  it('normal-map R11 Cancel while the islands are being prepared makes no provider call', async () => {
    const controller = new AbortController();
    const run = setupNormalRun({ prepare: 'wait', signal: controller.signal });
    const pending = runNormalGenerate(makeInputs(), run.deps);
    await tick();
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(run.generate).not.toHaveBeenCalled();
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
  });

  it('normal-map R11 Cancel while the normal map is being built stores nothing', async () => {
    const controller = new AbortController();
    const run = setupNormalRun({ finish: 'wait', signal: controller.signal });
    const pending = runNormalGenerate(makeInputs(), run.deps);
    await tick();
    await tick();
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(run.made).toEqual([]);
  });

  it('normal-map R11 a crash while building the normal map is shown and stores nothing', async () => {
    const run = setupNormalRun({ finish: 'crash' });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toEqual({ ok: false, error: { category: 'engine', retryable: false, message: 'The normal map could not be built.' } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
  });

  it('normal-map R11 a run cancelled before it starts makes no call', async () => {
    const controller = new AbortController();
    controller.abort();
    const run = setupNormalRun({ signal: controller.signal });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(run.generate).not.toHaveBeenCalled();
  });

  it('normal-map R11 a provider error is shown as albedo shows it and saves nothing', async () => {
    const run = setupNormalRun({ answer: 'provider-error' });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toEqual({ ok: false, error: { category: 'rate-limit', retryable: true, message: 'Too many requests.', retryAfterMs: 1000 } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
  });

  it('normal-map R11 a missing key says to add one in Settings; a cancelled unlock is a cancel', async () => {
    const missing = setupNormalRun({ keyed: false });
    expect(await runNormalGenerate(makeInputs(), missing.deps)).toMatchObject({ ok: false, error: { category: 'auth', message: 'Add a OpenAI key in Settings.' } });
    expect(missing.generate).not.toHaveBeenCalled();
    const cancelled = setupNormalRun({ unlock: 'cancelled' });
    expect(await runNormalGenerate(makeInputs(), cancelled.deps)).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(cancelled.deps.keys.resolveKey).not.toHaveBeenCalled();
  });

  it('normal-map R11 a Cancel that came while the key was being read stops the run before the provider call', async () => {
    const controller = new AbortController();
    const run = setupNormalRun({ signal: controller.signal });
    run.deps.keys.resolveKey = vi.fn(async () => {
      controller.abort();
      return resolved('secret');
    }) as never;
    expect(await runNormalGenerate(makeInputs(), run.deps)).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(run.generate).not.toHaveBeenCalled();
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
  });

  it('normal-map R11 Retry repeats the whole run, preparation included', async () => {
    const failing = setupNormalRun({ answer: 'provider-error' });
    await runNormalGenerate(makeInputs(), failing.deps);
    const retry = setupNormalRun();
    const result = await runNormalGenerate(makeInputs(), retry.deps);
    expect(result.ok).toBe(true);
    expect(retry.generate).toHaveBeenCalledTimes(1);
    expect(retry.work.prepare).toHaveBeenCalledTimes(1);
    expect(await retry.requests[0]!.images[0]!.text()).toBe('encoded-1');
  });

  it('normal-map R11 a source file that is gone fails the run before any call', async () => {
    const run = setupNormalRun({ sourceBlob: null });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result.ok).toBe(false);
    expect(run.generate).not.toHaveBeenCalled();
  });
});

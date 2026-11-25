import { describe, expect, it } from 'vitest';
import { runNormalGenerate } from '../../../src/app/generate/runNormalGenerate';
import { DEFAULT_PARAMS } from '../../../src/normalRecipe/reauthorParams';
import { makeInputs, setupNormalRun, SOURCE_SIDE } from './normalRunFakes';

describe('runNormalGenerate stores a height recipe with every normal map (normal-height-edit R12, normal-reauthor R17, R22)', () => {
  it('normal-height-edit R12 the picture stored is the normal made at the default params, and the recipe keeps the height as its base, kind height', async () => {
    const run = setupNormalRun();
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toEqual({ ok: true, value: { pictureId: 'normal-1', applied: true } });
    expect(run.work.finish).toHaveBeenCalledTimes(1);
    expect(await run.saveGeneratedPicture.mock.calls[0]![1].text()).toBe('encoded-3'); // 1 sheet, 2 base height, 3 normal
    expect(run.attachNormalRecipe).toHaveBeenCalledTimes(1);
    const [projectId, input] = run.attachNormalRecipe.mock.calls[0]!;
    expect([projectId, input.pictureId, input.baseKind, input.params]).toEqual(['p1', 'normal-1', 'height', DEFAULT_PARAMS]);
    expect(await input.base.text()).toBe('encoded-2');
  });

  it('normal-height-edit R12 the work gets the shown mesh and the height read at the sheet side, and returns pictures at the source side', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    const [, , mesh] = run.work.finish.mock.calls[0]!;
    expect(mesh.indices.length).toBe(6);
    const made = await run.work.finish.mock.results[0]!.value;
    expect(made.baseHeight.side).toBe(SOURCE_SIDE);
    expect(made.normal.side).toBe(SOURCE_SIDE);
  });

  it('normal-reauthor R22 the base, the picture and the recipe all have the source side', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.saveGeneratedPicture).toHaveBeenCalledWith('p1', expect.any(Blob), expect.objectContaining({ width: SOURCE_SIDE, height: SOURCE_SIDE }));
  });

  it('normal-reauthor R17 the order is: the picture, then its recipe, then the apply', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    const order = [run.saveGeneratedPicture, run.attachNormalRecipe, run.applyPicture].map((fn) => fn.mock.invocationCallOrder[0]!);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('normal-reauthor R17 the run log row gets the picture that is stored, not the base', async () => {
    const run = setupNormalRun();
    await runNormalGenerate(makeInputs(), run.deps);
    expect(await Promise.all(run.made.map((blob) => blob.text()))).toEqual(['encoded-3']);
  });

  it('normal-reauthor R17 a recipe that cannot be stored fails the whole run with the exact message and removes the picture just stored', async () => {
    const run = setupNormalRun({ attachFails: true });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'storage-failed', message: 'The normal map could not be saved.' } });
    expect(run.deletePictures).toHaveBeenCalledWith('p1', ['normal-1']);
    expect(run.applyPicture).not.toHaveBeenCalled();
  });

  it('normal-reauthor R17 a failing clean-up does not hide the failure: the same message, no throw', async () => {
    const run = setupNormalRun({ attachFails: true, deleteFails: true });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { message: 'The normal map could not be saved.' } });
  });

  it('normal-reauthor R17 a picture that cannot be stored attaches no recipe', async () => {
    const run = setupNormalRun({ saveFails: true });
    await runNormalGenerate(makeInputs(), run.deps);
    expect(run.attachNormalRecipe).not.toHaveBeenCalled();
    expect(run.deletePictures).not.toHaveBeenCalled();
  });

  it('normal-height-edit R12 a crash while making the normal is shown as the map not being built and stores nothing', async () => {
    const run = setupNormalRun({ finish: 'crash' });
    const result = await runNormalGenerate(makeInputs(), run.deps);
    expect(result).toMatchObject({ ok: false, error: { category: 'engine', message: 'The normal map could not be built.' } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(run.attachNormalRecipe).not.toHaveBeenCalled();
  });

  it('normal-height-edit R12 Cancel while making the normal stores nothing', async () => {
    const controller = new AbortController();
    const run = setupNormalRun({ finish: 'wait', signal: controller.signal });
    const pending = runNormalGenerate(makeInputs(), run.deps);
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    expect(await pending).toMatchObject({ ok: false, error: { category: 'aborted' } });
    expect(run.saveGeneratedPicture).not.toHaveBeenCalled();
    expect(run.attachNormalRecipe).not.toHaveBeenCalled();
  });
});

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADOPTED_PARAMS, DEFAULT_PARAMS, type ReauthorParams } from '../../../src/normalRecipe/reauthorParams';
import { PICTURE_ID, SAVED_PARAMS, createSessionFixture, type SessionFixture } from './sessionFixtures';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const P = (slopeDeg: number, seamRadius = 4, seamFlatten = 100): ReauthorParams => ({ slopeDeg, seamRadius, seamFlatten, sharpness: 0 });
const tag = (params: ReauthorParams): [number, number, number] => [params.slopeDeg, params.seamRadius, params.seamFlatten];

async function opened(options: Parameters<typeof createSessionFixture>[0] = {}): Promise<SessionFixture> {
  const fixture = createSessionFixture(options);
  await fixture.session.open(PICTURE_ID);
  return fixture;
}

describe('NormalReauthorSession: opening (normal-reauthor R2, R3, R16)', () => {
  it('normal-reauthor R3 opening a picture with a recipe loads its base file and the recipe params, shows the panel, and writes nothing', async () => {
    const fixture = await opened({ recipe: true });
    const state = fixture.session.getState();
    expect([state.phase, state.draft, state.applied, state.saved]).toEqual(['open', SAVED_PARAMS, SAVED_PARAMS, SAVED_PARAMS]);
    expect(fixture.reads).toEqual(['normals/base-1.png', 'pictures/pic-n1.png']); // the base to edit, the stored picture for the preview (R3)
    expect(fixture.panelOpen).toEqual([true]);
    expect(fixture.saves).toEqual([]);
    expect(fixture.shown).toEqual([]);
    expect(fixture.workers).toEqual([]);
  });

  it('normal-reauthor R16 opening a picture with no recipe adopts it: its own file is the base, params 45/4/0, nothing written', async () => {
    const fixture = await opened();
    const state = fixture.session.getState();
    expect([state.phase, state.draft, state.saved]).toEqual(['open', ADOPTED_PARAMS, ADOPTED_PARAMS]);
    expect(fixture.reads).toEqual(['pictures/pic-n1.png']);
    expect(fixture.saves).toEqual([]);
    expect(fixture.shown).toEqual([]);
  });

  it('normal-reauthor R2 an Enter that the table refuses does nothing: no read, no panel, no message', async () => {
    const fixture = createSessionFixture({ context: { generationRunning: true } });
    await fixture.session.open(PICTURE_ID);
    expect(fixture.session.getState().phase).toBe('closed');
    expect(fixture.reads).toEqual([]);
    expect(fixture.panelOpen).toEqual([]);
    expect(fixture.notices).toEqual([]);
  });

  it('normal-reauthor R2 opening while the panel is already open is refused (row 4) and changes nothing', async () => {
    const fixture = await opened();
    await fixture.session.open(PICTURE_ID);
    expect(fixture.reads).toHaveLength(1);
    expect(fixture.session.getState().phase).toBe('open');
  });

  it('normal-reauthor R2 a file that is listed but cannot be read leaves the panel closed with the file-missing message', async () => {
    const fixture = createSessionFixture();
    fixture.blobs.clear();
    await fixture.session.open(PICTURE_ID);
    expect(fixture.session.getState().phase).toBe('closed');
    expect(fixture.notices).toEqual(['The normal map file is missing.']);
    expect(fixture.panelOpen).toEqual([true, false]);
    expect(fixture.workers).toEqual([]);
  });

  it('normal-reauthor R2 a base file that is missing for a picture with a recipe is the same failure', async () => {
    const fixture = createSessionFixture({ recipe: true });
    fixture.blobs.delete('normals/base-1.png');
    await fixture.session.open(PICTURE_ID);
    expect(fixture.notices).toEqual(['The normal map file is missing.']);
    expect(fixture.session.getState().phase).toBe('closed');
  });

  it('normal-reauthor R2 a picture the project no longer has, and a model with no mesh, fail the same way', async () => {
    const noMesh = createSessionFixture({ mesh: null });
    await noMesh.session.open(PICTURE_ID);
    expect([noMesh.session.getState().phase, noMesh.notices]).toEqual(['closed', ['The normal map file is missing.']]);
    const ghost = createSessionFixture();
    await ghost.session.open('ghost');
    expect([ghost.session.getState().phase, ghost.notices]).toEqual(['closed', ['The normal map file is missing.']]);
  });

  it('normal-reauthor I7 a Close during loading ends in closed with no pixels shown, no job and the panel flag cleared', async () => {
    const fixture = createSessionFixture();
    const opening = fixture.session.open(PICTURE_ID);
    const closing = fixture.session.close();
    await Promise.all([opening, closing]);
    expect(fixture.session.getState().phase).toBe('closed');
    expect(fixture.shown).toEqual([]);
    expect(fixture.workers).toEqual([]);
    expect(fixture.saves).toEqual([]);
    expect(fixture.panelOpen.at(-1)).toBe(false);
    expect(fixture.notices).toEqual([]);
  });

  it('normal-reauthor R17 a picture deleted while it loads closes the panel with the deleted message and shows nothing', async () => {
    const fixture = createSessionFixture();
    const opening = fixture.session.open(PICTURE_ID);
    fixture.session.discard('deleted');
    await opening;
    expect([fixture.session.getState().phase, fixture.notices, fixture.shown]).toEqual(['closed', ['The normal map was deleted.'], []]);
  });
});

describe('NormalReauthorSession: editing (normal-reauthor R11, R12, R15)', () => {
  it('normal-reauthor R11 dragging a slider computes nothing: no worker is started', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.drag(P(60));
    fixture.session.drag(P(61));
    expect(fixture.workers).toEqual([]);
    expect(fixture.session.getState().draft).toEqual(P(61));
    expect(fixture.session.getState().applied).toEqual(SAVED_PARAMS);
  });

  it('normal-reauthor R11 a release posts one job with the base, the mesh and the clamped params; its result reaches the viewport for that picture', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(999, 4, 100));
    expect(fixture.workers).toHaveLength(1);
    const posted = fixture.lastWorker().requests[0]!;
    expect(posted.params).toEqual(P(80));
    expect(posted.mesh.indices).toEqual(new Uint32Array([0, 1, 2]));
    fixture.lastWorker().answer();
    expect(fixture.shown).toEqual([{ pictureId: PICTURE_ID, params: tag(P(80)) }]);
    expect(fixture.session.getState().applied).toEqual(P(80));
  });

  it('normal-reauthor R11 release x3 with one slow job runs exactly two jobs, first and last; the viewport sees the first and then the last, never the middle', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.session.release(P(30));
    fixture.session.release(P(40));
    expect(fixture.workers).toHaveLength(1);
    fixture.workers[0]!.answer();
    expect(fixture.workers).toHaveLength(2);
    expect(fixture.workers[1]!.requests[0]!.params).toEqual(P(40));
    fixture.workers[1]!.answer();
    expect(fixture.shown.map((entry) => entry.params)).toEqual([tag(P(20)), tag(P(40))]);
  });

  it('normal-reauthor R11 a release equal to the running params queues nothing, and one back to the applied values with nothing running starts no job', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.session.release(P(30));
    fixture.session.release(P(20)); // clears the waiting one: the running job already makes it
    fixture.workers[0]!.answer();
    expect(fixture.workers).toHaveLength(1);
    fixture.session.release(P(20));
    expect(fixture.workers).toHaveLength(1);
  });

  it('normal-reauthor R4 Reset goes back to the saved values by the same path as a release', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    fixture.session.reset();
    expect(fixture.workers[1]!.requests[0]!.params).toEqual(SAVED_PARAMS);
    fixture.workers[1]!.answer();
    expect(fixture.session.getState().applied).toEqual(SAVED_PARAMS);
  });

  it('normal-reauthor R12 an edit touches nothing but the picture: the only store calls are the base read and the saves of that picture', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.reads).toEqual(['normals/base-1.png', 'pictures/pic-n1.png']); // both at opening; none while editing
    expect(fixture.saves.map((save) => save.pictureId)).toEqual([PICTURE_ID]);
    expect(fixture.shown.every((entry) => entry.pictureId === PICTURE_ID)).toBe(true);
  });

  it('normal-reauthor R15 a job that fails leaves the pictures and the sliders at the last applied values, drops the waiting job, and keeps the panel open', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.session.release(P(30)); // waiting
    fixture.workers[0]!.answerFailed();
    expect(fixture.workers).toHaveLength(1);
    expect(fixture.notices).toEqual(['The normal map could not be updated.']);
    const state = fixture.session.getState();
    expect([state.phase, state.draft, state.applied, state.running, state.waiting]).toEqual(['open', SAVED_PARAMS, SAVED_PARAMS, null, null]);
    expect(fixture.shown).toEqual([]);
    fixture.session.release(P(50)); // and the next release works
    expect(fixture.workers).toHaveLength(2);
  });

  it('normal-reauthor R15 a worker that crashes is a failed job, with one message per failed job', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.workers[0]!.crash();
    fixture.session.release(P(30));
    fixture.workers[1]!.crash();
    expect(fixture.notices).toEqual(['The normal map could not be updated.', 'The normal map could not be updated.']);
    expect(fixture.session.getState().phase).toBe('open');
  });

  it('normal-reauthor I6 an answer of a job the session no longer waits for never reaches the viewport', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.session.discard('unloaded');
    fixture.workers[0]!.answer();
    expect(fixture.shown).toEqual([]);
  });
});

describe('NormalReauthorSession: saving when idle (normal-reauthor R13, R15, R16, I4)', () => {
  it('normal-reauthor R13 one write 2 s after the last finished job: nothing at 1999 ms, one write at 2000 ms with the applied params and pixels', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(1999);
    expect(fixture.saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(fixture.saves).toHaveLength(1);
    expect(fixture.saves[0]).toMatchObject({ pictureId: PICTURE_ID, params: P(20), tag: 20, base: undefined });
    expect(fixture.session.getState().save).toBe('clean');
    expect(fixture.session.getState().saved).toEqual(P(20));
  });

  it('normal-reauthor R13 finished jobs less than 2 s apart give one write, 2 s after the last', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(1500);
    fixture.session.release(P(30));
    fixture.workers[1]!.answer();
    await vi.advanceTimersByTimeAsync(1999);
    expect(fixture.saves).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(fixture.saves.map((save) => save.params)).toEqual([P(30)]);
  });

  it('normal-reauthor R13 an edit never writes by itself: with no finished job, no write however long it waits', async () => {
    const fixture = await opened({ recipe: true });
    fixture.session.drag(P(60));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(fixture.saves).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('normal-reauthor R16 the first write of an adopted picture carries its base file; the next write carries none', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.saves[0]!.base).toBeInstanceOf(Blob);
    expect(await fixture.saves[0]!.base!.arrayBuffer().then((buffer) => [...new Uint8Array(buffer)])).toEqual([7]); // the picture's own bytes
    fixture.session.release(P(30));
    fixture.workers[1]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.saves[1]!.base).toBeUndefined();
  });

  it('normal-reauthor R16 a slider that goes back to the adopted values writes nothing', async () => {
    const fixture = await opened();
    fixture.session.release(ADOPTED_PARAMS);
    await vi.advanceTimersByTimeAsync(5000);
    expect([fixture.workers.length, fixture.saves.length]).toEqual([0, 0]);
  });

  it('normal-reauthor R15 a write that fails keeps the new pixels, shows the message once until a write succeeds, and retries at the next finished job', async () => {
    const fixture = await opened({ recipe: true });
    fixture.saveOutcome = 'fail';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.notices).toEqual(['The normal map is not saved.']);
    expect(fixture.session.getState().save).toBe('dirty');
    expect(fixture.shown).toHaveLength(1);
    expect(fixture.resyncs).toEqual([]);
    await vi.advanceTimersByTimeAsync(10_000); // no timer retry
    expect(fixture.saves).toHaveLength(1);
    fixture.session.release(P(30));
    fixture.workers[1]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.saves).toHaveLength(2);
    expect(fixture.notices).toHaveLength(1); // still failing: no second message
    fixture.saveOutcome = 'saved';
    fixture.session.release(P(40));
    fixture.workers[2]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.session.getState()).toMatchObject({ save: 'clean', writeError: false, saved: P(40) });
    fixture.saveOutcome = 'fail';
    fixture.session.release(P(50));
    fixture.workers[3]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.notices).toHaveLength(2); // a success cleared the flag, so the next failure speaks again
  });

  it('normal-reauthor R15 a write that throws is a failed write, not a crash', async () => {
    const fixture = await opened({ recipe: true });
    fixture.saveOutcome = 'throw';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.session.getState()).toMatchObject({ phase: 'open', save: 'dirty', writeError: true });
    expect(fixture.notices).toEqual(['The normal map is not saved.']);
  });

  it('normal-reauthor I12 a write answered gone closes the panel with the deleted message and nothing is shown or written again', async () => {
    const fixture = await opened({ recipe: true });
    fixture.saveOutcome = 'gone';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.session.getState().phase).toBe('closed');
    expect(fixture.notices).toEqual(['The normal map was deleted.']);
    expect(fixture.panelOpen.at(-1)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
    expect(fixture.workers[0]!.terminated).toBe(true);
  });

  it('normal-reauthor I4 after edits and idle, what the store holds was made from the params the panel shows as saved', async () => {
    const fixture = await opened({ recipe: true });
    for (const slope of [20, 35, 70]) {
      fixture.session.release(P(slope));
      fixture.lastWorker().answer();
      await vi.advanceTimersByTimeAsync(2000);
      const state = fixture.session.getState();
      expect([state.save, state.saved, state.applied]).toEqual(['clean', P(slope), P(slope)]);
      expect(fixture.saves.at(-1)).toMatchObject({ params: P(slope), tag: slope });
    }
  });
});

describe('NormalReauthorSession: defaults', () => {
  it('normal-reauthor R4 the defaults a panel starts from for a new picture are the fixed 45, 4, 100', () => {
    expect(DEFAULT_PARAMS).toEqual(P(45));
  });
});

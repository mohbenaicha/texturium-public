import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReauthorParams } from '../../../src/normalRecipe/reauthorParams';
import { PICTURE_ID, SAVED_PARAMS, createSessionFixture, type SessionFixture } from './sessionFixtures';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const P = (slopeDeg: number, seamRadius = 4, seamFlatten = 100): ReauthorParams => ({ slopeDeg, seamRadius, seamFlatten, sharpness: 0 });

async function opened(options: Parameters<typeof createSessionFixture>[0] = { recipe: true }): Promise<SessionFixture> {
  const fixture = createSessionFixture(options);
  await fixture.session.open(PICTURE_ID);
  return fixture;
}
/** True once the promise has settled (after the pending work has run). */
async function isSettled(promise: Promise<void>): Promise<boolean> {
  let settled = false;
  void promise.then(() => void (settled = true));
  await vi.advanceTimersByTimeAsync(0);
  return settled;
}
const expectReleased = (fixture: SessionFixture): void => {
  expect(fixture.session.getState().phase).toBe('closed');
  expect(fixture.panelOpen.at(-1)).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  for (const worker of fixture.workers) expect(worker.terminated).toBe(true);
};

describe('NormalReauthorSession: Close (normal-reauthor R14, R21, I7)', () => {
  it('normal-reauthor R14 Close with nothing changed closes at once, writes nothing and releases everything', async () => {
    const fixture = await opened();
    await fixture.session.close();
    expectReleased(fixture);
    expect(fixture.saves).toEqual([]);
    expect(fixture.notices).toEqual([]);
  });

  it('normal-reauthor R14 Close waits for the running job and the waiting one, saves the last, then releases the worker, the timer and the buffers', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    fixture.session.release(P(30)); // waiting
    const closing = fixture.session.close();
    expect(await isSettled(closing)).toBe(false);
    fixture.workers[0]!.answer();
    expect(await isSettled(closing)).toBe(false); // the waiting job runs
    fixture.workers[1]!.answer();
    await closing;
    expect(fixture.saves.map((save) => save.params)).toEqual([P(30)]);
    expect(fixture.shown.map((entry) => entry.params[0])).toEqual([20, 30]);
    expectReleased(fixture);
    expect(fixture.resyncs).toEqual([]);
  });

  it('normal-reauthor R14 Close does not resolve until the write has finished', async () => {
    const fixture = await opened();
    fixture.holdSaves();
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    const closing = fixture.session.close();
    await vi.advanceTimersByTimeAsync(0);
    expect(fixture.saves).toHaveLength(1);
    expect(await isSettled(closing)).toBe(false);
    fixture.settleSaves('saved');
    await closing;
    expectReleased(fixture);
  });

  it('normal-reauthor R13 a save timer that is due at the same moment as Close gives exactly one write', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(1999);
    const closing = fixture.session.close();
    await vi.advanceTimersByTimeAsync(1);
    await closing;
    expect(fixture.saves).toHaveLength(1);
    expectReleased(fixture);
  });

  it('normal-reauthor R14 the user cannot move a slider while closing: the extra release starts no job', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    const closing = fixture.session.close();
    fixture.session.release(P(70));
    fixture.session.drag(P(75));
    fixture.workers[0]!.answer();
    await closing;
    expect(fixture.workers).toHaveLength(1);
    expect(fixture.saves.map((save) => save.params)).toEqual([P(20)]);
  });

  it('normal-reauthor R15 a Close whose write fails still closes, shows the message, and re-syncs the viewport to the stored picture', async () => {
    const fixture = await opened();
    fixture.saveOutcome = 'fail';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await fixture.session.close();
    expectReleased(fixture);
    expect(fixture.notices).toEqual(['The normal map is not saved.']);
    expect(fixture.resyncs).toEqual([PICTURE_ID]);
  });

  it('normal-reauthor R15 a Close after a write that already failed shows the message once, not twice', async () => {
    const fixture = await opened();
    fixture.saveOutcome = 'fail';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await vi.advanceTimersByTimeAsync(2000);
    await fixture.session.close();
    expect(fixture.notices).toEqual(['The normal map is not saved.']);
    expect(fixture.resyncs).toEqual([PICTURE_ID]);
    expectReleased(fixture);
  });

  it('normal-reauthor R14 Close on a closed session resolves at once and does nothing', async () => {
    const fixture = createSessionFixture();
    await fixture.session.close();
    expect(fixture.panelOpen).toEqual([]);
  });

  it('normal-reauthor R21 after Close the panel can be opened again with a clean state (the fake store keeps its recipe, so it reads the stored params)', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await fixture.session.close();
    await fixture.session.open(PICTURE_ID);
    expect(fixture.session.getState()).toMatchObject({ phase: 'open', draft: SAVED_PARAMS, applied: SAVED_PARAMS, saved: SAVED_PARAMS, save: 'clean', running: null, waiting: null, closing: 'none' });
    expect(fixture.panelOpen).toEqual([true, false, true]);
  });
});

describe('NormalReauthorSession: Flush (normal-reauthor R13, R15)', () => {
  it('normal-reauthor R13 Flush on a clean panel resolves at once and the panel stays open', async () => {
    const fixture = await opened();
    await fixture.session.flush();
    expect(fixture.session.getState().phase).toBe('open');
    expect(fixture.saves).toEqual([]);
  });

  it('normal-reauthor R13 Flush waits for the running job and the write, then the panel stays open and keeps working', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    const flushing = fixture.session.flush();
    expect(await isSettled(flushing)).toBe(false);
    fixture.workers[0]!.answer();
    await flushing;
    expect(fixture.saves.map((save) => save.params)).toEqual([P(20)]);
    expect(vi.getTimerCount()).toBe(0);
    expect(fixture.session.getState()).toMatchObject({ phase: 'open', closing: 'none', save: 'clean' });
    fixture.session.release(P(30));
    expect(fixture.workers).toHaveLength(2);
  });

  it('normal-reauthor R15 a Flush whose write fails resolves anyway with the message, and the panel stays open and dirty', async () => {
    const fixture = await opened();
    fixture.saveOutcome = 'fail';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await fixture.session.flush();
    expect(fixture.notices).toEqual(['The normal map is not saved.']);
    expect(fixture.session.getState()).toMatchObject({ phase: 'open', closing: 'none', save: 'dirty' });
    expect(fixture.resyncs).toEqual([]);
  });

  it('normal-reauthor R15 a failing Flush and then a failing Close show one message', async () => {
    const fixture = await opened();
    fixture.saveOutcome = 'fail';
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    await fixture.session.flush();
    await fixture.session.close();
    expect(fixture.notices).toEqual(['The normal map is not saved.']);
    expectReleased(fixture);
  });

  it('normal-reauthor R13 two Flushes at once both resolve after one write', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    const first = fixture.session.flush();
    const second = fixture.session.flush();
    fixture.workers[0]!.answer();
    await Promise.all([first, second]);
    expect(fixture.saves).toHaveLength(1);
  });

  it('normal-reauthor R13 a Flush on a closed session and during loading resolves at once', async () => {
    const closed = createSessionFixture();
    await closed.session.flush();
    const loading = createSessionFixture();
    const opening = loading.session.open(PICTURE_ID);
    await loading.session.flush();
    await opening;
    expect(loading.session.getState().phase).toBe('open');
  });

  it('normal-reauthor R14 a Close that arrives during a Flush takes over: the panel closes when the work is done', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    const flushing = fixture.session.flush();
    const closing = fixture.session.close();
    fixture.workers[0]!.answer();
    await Promise.all([flushing, closing]);
    expectReleased(fixture);
    expect(fixture.saves).toHaveLength(1);
  });
});

describe('NormalReauthorSession: Discard (normal-reauthor T30, R17, I12)', () => {
  it('normal-reauthor R17 a delete during a running job closes at once without saving, ends the worker and says the map was deleted', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    fixture.session.discard('deleted');
    expectReleased(fixture);
    expect(fixture.notices).toEqual(['The normal map was deleted.']);
    fixture.workers[0]!.answer(); // a late answer
    await vi.advanceTimersByTimeAsync(5000);
    expect(fixture.shown).toEqual([]);
    expect(fixture.saves).toEqual([]);
  });

  it('normal-reauthor T30 unloading the model closes without saving and without a message', async () => {
    const fixture = await opened();
    fixture.session.release(P(20));
    fixture.workers[0]!.answer();
    fixture.session.discard('unloaded');
    expectReleased(fixture);
    expect(fixture.notices).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(fixture.saves).toEqual([]);
  });

  it('normal-reauthor I12 a delete while a write is in flight: the write answers saved or gone afterwards and the session stays closed, shows nothing, starts nothing', async () => {
    for (const outcome of ['saved', 'gone', 'fail'] as const) {
      const fixture = await opened();
      fixture.holdSaves();
      fixture.session.release(P(20));
      fixture.workers[0]!.answer();
      await vi.advanceTimersByTimeAsync(2000);
      expect(fixture.saves).toHaveLength(1);
      fixture.session.discard('deleted');
      fixture.settleSaves(outcome);
      await vi.advanceTimersByTimeAsync(5000);
      expectReleased(fixture);
      expect(fixture.notices).toEqual(['The normal map was deleted.']);
      expect(fixture.shown).toHaveLength(1);
    }
  });

  it('normal-reauthor I12 a write that was in flight when the panel was closed and re-opened on another session cannot touch the new one', async () => {
    for (const outcome of ['saved', 'gone', 'fail'] as const) {
      const fixture = await opened();
      fixture.holdSaves();
      fixture.session.release(P(20));
      fixture.workers[0]!.answer();
      await vi.advanceTimersByTimeAsync(2000);
      fixture.session.discard('unloaded');
      await fixture.session.open(PICTURE_ID);
      const before = fixture.session.getState();
      fixture.settleSaves(outcome);
      await vi.advanceTimersByTimeAsync(0);
      expect(fixture.session.getState()).toEqual(before);
      expect(fixture.notices).toEqual([]);
    }
  });

  it('normal-reauthor T31 a Discard on a closed session changes nothing and shows no message', async () => {
    const fixture = createSessionFixture();
    fixture.session.discard('deleted');
    expect([fixture.notices, fixture.panelOpen]).toEqual([[], []]);
  });
});

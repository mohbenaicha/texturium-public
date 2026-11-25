import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReauthorParams } from '../../../src/normalRecipe/reauthorParams';
import { HEIGHT_PARAMS, PICTURE_ID, createSessionFixture, type SessionFixture } from './sessionFixtures';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

const P = (slopeDeg: number, sharpness = 0): ReauthorParams => ({ slopeDeg, seamRadius: 4, seamFlatten: 100, sharpness });
type Posted = { kind: string; loadId?: number; params?: ReauthorParams; jobId?: number };
const postedOf = (fixture: SessionFixture): Posted[] => fixture.lastWorker().requests as unknown as Posted[];

/** Opens a height picture and answers the worker's load. */
async function openedHeight(): Promise<SessionFixture> {
  const fixture = createSessionFixture({ recipe: 'height' });
  const opening = fixture.session.open(PICTURE_ID);
  await fixture.settle();
  fixture.lastWorker().answerLoaded();
  await opening;
  return fixture;
}

describe('NormalReauthorSession: a height picture (normal-height-edit R15)', () => {
  it('normal-height-edit R15 opening loads the base height into ONE worker, shows "open" only after loaded, and posts nothing else', async () => {
    const fixture = createSessionFixture({ recipe: 'height' });
    const opening = fixture.session.open(PICTURE_ID);
    await fixture.settle();
    expect(fixture.session.getState().phase).toBe('loading');
    expect(fixture.workers).toHaveLength(1);
    expect(postedOf(fixture).map((request) => request.kind)).toEqual(['load']);
    fixture.lastWorker().answerLoaded();
    await opening;
    expect(fixture.session.getState()).toMatchObject({ phase: 'open', applied: HEIGHT_PARAMS });
    expect(fixture.saves).toEqual([]);
  });

  it('normal-height-edit R15 every release goes to the same worker as a release with the load id; a Sharpness release carries sharpness', async () => {
    const fixture = await openedHeight();
    const loadId = postedOf(fixture)[0]!.loadId;
    fixture.session.release(P(60, 1.5));
    fixture.lastWorker().answer();
    fixture.session.release(P(61, 1.5));
    fixture.lastWorker().answer();
    expect(fixture.workers).toHaveLength(1);
    expect(fixture.workers[0]!.terminated).toBe(false);
    expect(postedOf(fixture).slice(1)).toMatchObject([
      { kind: 'release', loadId, params: P(60, 1.5) },
      { kind: 'release', loadId, params: P(61, 1.5) },
    ]);
    expect(fixture.shown).toHaveLength(2);
  });

  it('normal-height-edit R15 a worker whose load fails leaves the panel closed with the file-missing message', async () => {
    const fixture = createSessionFixture({ recipe: 'height' });
    const opening = fixture.session.open(PICTURE_ID);
    await fixture.settle();
    fixture.lastWorker().answerFailed();
    await opening;
    expect(fixture.session.getState().phase).toBe('closed');
    expect(fixture.notices).toEqual(['The normal map file is missing.']);
    expect(fixture.workers[0]!.terminated).toBe(true);
  });

  it.each(['coloured', 'wrong-side'] as const)('normal-height-edit R14 a height base that is %s is refused: file-missing message, panel closed, no worker started', async (heightBase) => {
    const fixture = createSessionFixture({ recipe: 'height', heightBase });
    await fixture.session.open(PICTURE_ID);
    expect(fixture.session.getState().phase).toBe('closed');
    expect(fixture.notices).toEqual(['The normal map file is missing.']);
    expect(fixture.workers).toEqual([]);
  });

  it('normal-height-edit R15 closing frees the worker, and a close during loading too', async () => {
    const fixture = await openedHeight();
    await fixture.session.close();
    expect(fixture.workers[0]!.terminated).toBe(true);
    const early = createSessionFixture({ recipe: 'height' });
    const opening = early.session.open(PICTURE_ID);
    await early.settle();
    const closing = early.session.close();
    early.lastWorker().answerLoaded(); // the load finishes, then the panel closes and frees the worker
    await opening;
    await closing;
    expect(early.workers[0]!.terminated).toBe(true);
    expect(early.session.getState().phase).toBe('closed');
  });

  it('normal-height-edit R15 a crashed worker is a failed job; a later release fails at once instead of reading an empty cache', async () => {
    const fixture = await openedHeight();
    fixture.session.release(P(60));
    fixture.lastWorker().crash();
    expect(fixture.notices).toEqual(['The normal map could not be updated.']);
    expect(fixture.shown).toEqual([]);
    fixture.session.release(P(62));
    await fixture.settle();
    expect(fixture.shown).toEqual([]);
  });

  it('normal-height-edit R13 the first write of a height picture carries no base file (the recipe already has one)', async () => {
    const fixture = await openedHeight();
    fixture.session.release(P(60, 1));
    fixture.lastWorker().answer();
    await vi.advanceTimersByTimeAsync(2000);
    expect(fixture.saves).toHaveLength(1);
    expect(fixture.saves[0]).toMatchObject({ pictureId: PICTURE_ID, base: undefined });
    expect(fixture.saves[0]!.params.sharpness).toBe(1);
  });
});

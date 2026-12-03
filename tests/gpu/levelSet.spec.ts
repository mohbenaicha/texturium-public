// Engine R60-R68 on the real GPU, through the session (tests/gpu/levelSetHarness.ts).
import { expect, test, type Page } from '@playwright/test';
import type * as Harness from './levelSetHarness';

type Fixtures = typeof Harness;
type FixtureName = keyof Fixtures;

async function run<K extends FixtureName>(page: Page, name: K, ...args: Parameters<Fixtures[K]>): Promise<Awaited<ReturnType<Fixtures[K]>>> {
  await page.goto('/tests/gpu/harness.html');
  return page.evaluate(
    async ([fixture, values]) => {
      const path = '/tests/gpu/levelSetHarness.ts';
      const harness = (await import(/* @vite-ignore */ path)) as Record<string, (...input: unknown[]) => Promise<unknown>>;
      return harness[fixture as string]!(...(values as unknown[]));
    },
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fixtures[K]>>>;
}

test('engine R63 R65 R66 R67 the last layer raised takes the overlap; preview, save, undo and redo agree', async ({ page }) => {
  const result = await run(page, 'levelOverlapFixture');
  expect(result.valuesDuring[1]).toBe(1); // the other layer's value is left alone
  expect(result.pointAfter).not.toEqual(result.pointBefore);
  expect(result.insideChanged).toBeGreaterThan(500);
  expect(result.outsideChanged).toBe(0);
  expect(result.previewInAreas).toBe(0); // lines and dots only
  expect(result.previewDiffers).toBeLessThan(result.insideChanged / 400);
  expect(result.savedAfterFirst).toBe(0);
  expect(result.savedAfterSecond).toBeGreaterThan(0);
  expect(result.secondLayerRange.min).toBeLessThan(1);
  expect(result.firstLayerTiles).toBe(0); // unbrushed stays exactly unbrushed
  expect(result.undoDiffers).toBe(0);
  expect(result.redoDiffers).toBe(0);
  expect(result.valuesUndone[0]).toBe(0.5);
  expect(result.canUndo).toBe(true);
});

for (const atlasPx of [1024, 2048, 4096]) {
  test(`engine R65 R66 at ${atlasPx} the takeover is stored where the layer holds the spot and nowhere else`, async ({ page }) => {
    test.setTimeout(180_000);
    const { frontOnTop, againOnTop } = await run(page, 'levelPlacementFixture', atlasPx);
    for (const side of [frontOnTop, againOnTop]) {
      expect(side.wrong).toBe(0);
      expect(side.held).toBeGreaterThan(500);
      expect(side.kept).toBeGreaterThan(1000);
    }
  });
}

test('engine R63 R65 over random runs of Layer drags the saved brush values follow the rule and the last raise wins', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await run(page, 'levelHistoryFixture', 200);
  expect(result.wrong).toBe(0);
  expect(result.lost).toBe(0);
  expect(result.held).toBeGreaterThan(1000);
  expect(result.wins).toBeGreaterThan(1000);
});

test('engine R68 R70 an export asked for at once is whole, an open drag is left out, and a stroke ends without reading on the spot', async ({ page }) => {
  const result = await run(page, 'levelSaveFixture');
  expect(result.dragSettling).toBe(true);
  expect(result.dragSettlingAfterExport).toBe(false);
  expect(result.earlyValue).toBe(1);
  expect(result.earlyTiles).toBeGreaterThan(0);
  expect(result.openValue).toBe(1); // not the value the open drag shows
  expect(result.openTiles).toBe(0);
  expect(result.shown).toBeLessThan(1);
  expect(result.strokeSettling).toBe(true);
  expect(result.strokeTiles).toBeGreaterThan(0);
});

test('engine R70 a release the lost context takes with it is undone in the values and the tiles', async ({ page }) => {
  const result = await run(page, 'levelLostReleaseFixture');
  expect(result.exported).toEqual(result.before);
  expect(result.shown).toEqual(result.before);
  expect(result.tiles).toBe(0);
  expect(result.canUndo).toBe(true);
  expect(result.phase).toBe('rebuilding');
  expect(result.settling).toBe(false);
});

test('engine R65 a layer raised earlier in the same stroke yields to the next one', async ({ page }) => {
  const result = await run(page, 'levelSameStrokeFixture');
  expect(result.second).toBeCloseTo(2, 2); // level 1 over value 0.5
  expect(result.first).toBeCloseTo(1.8, 2); // held at level 0.9
});

test('engine R59 R65 a layer yields to a brush with its own angle limit even where it faces away more than that', async ({ page }) => {
  const result = await run(page, 'levelBrushAngleFixture');
  expect(result.angles[0]).toBeLessThan(35);
  expect(result.angles[1]).toBeGreaterThan(45);
  expect(result.angles[1]).toBeLessThan(70);
  expect(result.raised).toBeCloseTo(2, 2);
  expect(result.yielded).toBeCloseTo(0.8, 2);
});

test('engine R62 R65 brush targets are levels and a brush Add takes a spot from a layer at the top', async ({ page }) => {
  const result = await run(page, 'levelBrushFixture');
  expect(result.pointTaken).not.toEqual(result.pointBefore);
  expect(result.farChanged).toBe(0);
  expect(result.added.max).toBeCloseTo(2, 2); // level 1 over value 0.5
  expect(result.yielded.min).toBeCloseTo(0.8, 2); // held at level 0.9, not wiped
  expect(result.yielded.max).toBe(1);
  expect(result.removed.min).toBeCloseTo(0, 2); // level 0
  expect(result.restored).toEqual({ min: 1, max: 1 });
  expect(result.equalized.max).toBeLessThanOrEqual(1.81); // never past level 0.9
});

test('engine R63 a brushed patch keeps its lead while its layer is lowered and fades to nothing when dragged on', async ({ page }) => {
  const result = await run(page, 'levelCarryFixture');
  expect(result.brushed.max).toBeGreaterThan(1.2);
  expect(result.lowered.max).toBeCloseTo(result.brushed.max, 1);
  expect(result.values[0]).toBe(0);
  expect(result.zeroed.max).toBeLessThanOrEqual(1.001);
});

test('engine R60 where one control was used a level set draws as an older set does', async ({ page }) => {
  const differing = await run(page, 'levelSameAsOlderFixture');
  expect(differing.slice(0, 3)).toEqual([0, 0, 0]);
});

test('engine R68 the GPU reads normally while a release is still being copied back', async ({ page }) => {
  const { lit, duringDiffers } = await run(page, 'levelReadDuringCopyFixture');
  expect(lit[1]).toBeGreaterThan(lit[0]! / 2);
  expect(duringDiffers).toBe(0);
});

test('engine R68 releasing and saving a drag on the largest maps never blocks for more than 16 ms', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await run(page, 'levelStallFixture', 4096);
  console.log(JSON.stringify(result));
  expect(result.brushedTiles).toBeGreaterThan(1000);
  expect(result.changed).toBeGreaterThan(1000);
  expect(result.wrong).toBe(0);
  expect(result.firstReleaseMs).toBeLessThanOrEqual(16);
  expect(result.longestMs).toBeLessThanOrEqual(16);
  expect(result.undoCallMs).toBeLessThanOrEqual(50);
});

test('engine R68 an open drag on the largest maps costs under 0.5 ms a frame over the older rule', async ({ page }) => {
  test.setTimeout(180_000);
  const { levelMs, olderMs, extraMs } = await run(page, 'levelFrameFixture', 4096);
  console.log(JSON.stringify({ levelMs, olderMs }));
  expect(extraMs).toBeLessThan(0.5);
});

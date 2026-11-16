import { expect, test } from '@playwright/test';

type Rec = Record<string, unknown>;
let r: Rec;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'tileJournalFixture' in window.harness);
  r = await page.evaluate(() => window.harness.tileJournalFixture()) as Rec;
  await page.close();
});

// Compositing T4 (architecture A6): the tile journal.
test('R21 each stroke changes the maps, and Undo and Redo walk them byte for byte on all four maps', () => {
  const changed = r['strokesChanged'] as number[][];
  for (const stroke of changed) expect(stroke.slice(0, 2).every((count) => count > 0), 'albedo and orm changed').toBe(true);
  expect(r['flagsAfterStrokes']).toEqual([true, false]);
  expect(r['undo2'], 'undo returns true and restores albedo, orm, height and the recomposed normal exactly').toEqual([true, 0, 0, 0, 0]);
  expect(r['flagsMid']).toEqual([true, true]);
  expect(r['undo1']).toEqual([true, 0, 0, 0, 0]);
  expect(r['undoEmpty']).toBe(false);
  expect(r['redo1']).toEqual([true, 0, 0, 0, 0]);
  expect(r['redo2']).toEqual([true, 0, 0, 0, 0]);
  expect(r['redoEmpty']).toBe(false);
});

test('R21 a new stroke clears Redo', () => {
  expect(r['redoClearedByStroke']).toEqual([false, true, 0]);
});

test('A6 a tile is saved once per stroke, and only for the maps painted', () => {
  expect(r['slotsOneStroke']).toEqual({ albedo: 4, orm: 4, height: 0, slope: 0, override: 0 });
});

test('R21 the budget counts bytes: the oldest strokes drop out silently and the rest still undo exactly', () => {
  expect(r['budgetUndone'], 'two pages per map of eight slots hold four strokes of four tiles').toBe(4);
  expect(r['budgetLandedOnState']).toEqual([0, 0]);
  expect(r['budgetNotInitial']).toBe(true);
});

test('R21 E6 one stroke larger than the whole budget is applied but not kept, and earlier strokes stop being undoable', () => {
  expect(r['smallKept']).toEqual({ kept: true });
  expect(r['bigKept']).toEqual({ kept: false });
  expect(r['bigApplied']).toBe(true);
  expect(r['afterBig']).toEqual([false, false]);
});

test('A4.5 undo and redo leave the renderer as found, and raise no GL error', () => {
  expect(r['stateTarget']).toBe(true);
  expect(r['stateColourMask']).toEqual([true, true, true, true]);
  expect(r['glError']).toBe(0);
});

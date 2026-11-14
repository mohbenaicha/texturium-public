import { expect, test } from '@playwright/test';

type Rec = Record<string, unknown>;
let r: Rec;

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'paintSessionFixture' in window.harness);
  r = await page.evaluate(() => window.harness.paintSessionFixture()) as Rec;
  await page.close();
});

// Compositing T5: the paint session.
test('R10 a stroke paints along its path and nowhere else; Undo is available', () => {
  expect(r['strokePainted']).toEqual([true, true, true, false]);
  expect(r['strokeFlags']).toEqual([true, false, true]);
});

test('R37 a one-pixel frame budget draws a stamp per frame and the stroke still completes', () => {
  expect(r['budgetPainted']).toBe(true);
  expect(r['budgetSteps'] as number).toBeGreaterThan(r['strokeSteps'] as number);
});

test('R21 Undo and Redo walk the strokes byte for byte, and a new stroke clears Redo', () => {
  expect(r['undoFlags']).toEqual([true, false]);
  expect(r['undo']).toEqual([true, 0]);
  expect(r['redo']).toEqual([true, 0]);
  expect(r['redoCleared']).toBe(false);
});

test('R37 Undo of a half-drawn stroke drops the queued rest and undoes what was drawn', () => {
  expect(r['halfUndo']).toEqual([true, 0]);
  expect(r['halfMore']).toBe(false);
});

test('R5 R10 with no shape chosen a press paints nothing', () => {
  expect(r['noShape']).toEqual([0, false]);
});

test('R13 the ghost line paints nothing, a committed line and the next one continue from its end', () => {
  expect(r['ghostCount'] as number).toBeGreaterThan(2);
  expect(r['ghostPaintedNothing']).toBe(true);
  expect(r['lines']).toEqual([true, true, true, true]);
  expect(r['lineUndo']).toEqual([true, true, false]);
  expect(r['markerCleared']).toBe(false);
});

test('R22 Done reads only the maps a stroke wrote, and first draws what is queued', () => {
  const plain = r['plain'] as unknown[];
  expect(plain[0]).toEqual(['albedo', 'rough', 'metal']);
  expect(plain.slice(1)).toEqual([true, true, true, true, true]);
  expect(r['full']).toEqual([['albedo', 'rough', 'metal', 'height', 'normal'], true, true]);
});

test('R71 the same seeds and path give the same picture', () => {
  expect(r['deterministicDiffs']).toBe(0);
});

test('R37 a stroke past its stamp cap is reported', () => {
  expect(r['notice']).toBe('too-many-stamps');
  expect(r['glError']).toBe(0);
});

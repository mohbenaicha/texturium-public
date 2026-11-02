import { expect, test } from '@playwright/test';
import type { SheetCapture } from './captureSheetHarness';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

// Custom C3 (R9-R11): what captureSheet draws is what fitSheet / fitAuxGrid planned.
function expectSheetFollowsItsFit(sheet: SheetCapture, expectedImageIndex: number): void {
  const { width, height } = sheet.fitRenderCanvas;
  expect(sheet.pngSize).toEqual({ width, height }); // the PNG is the render canvas of the fit
  expect(sheet.capturedRenderCanvas).toEqual(sheet.fitRenderCanvas);
  expect(sheet.capturedCanvas).toEqual(sheet.fitCanvas);
  expect(sheet.imageIndexes).toEqual(sheet.tiles.map(() => expectedImageIndex)); // every camera records the sheet's place in the set
  expect(sheet.squarePx).toEqual(sheet.fitSquarePx);
  sheet.tiles.forEach((tile, position) => {
    // the camera record keeps the fit's crop rect, a fraction of the sheet, and that is where the tile sits in pixels
    expect(tile.cropRectOfCamera).toEqual(tile.cropRectOfFit);
    expect(tile.cropRectOfFit.x * width).toBeCloseTo(tile.content.x, 6);
    expect(tile.cropRectOfFit.y * height).toBeCloseTo(tile.content.y, 6);
    expect(tile.cropRectOfFit.w * width).toBeCloseTo(tile.content.w, 6);
    expect(tile.cropRectOfFit.h * height).toBeCloseTo(tile.content.h, 6);
    expect(tile.content.x + tile.content.w).toBeLessThanOrEqual(width);
    expect(tile.content.y + tile.content.h).toBeLessThanOrEqual(height);
    // the tile holds the model: a visible share of its pixels, and nothing of it is cut off at the tile edge on both axes of the box
    expect(tile.modelShare, `tile ${position} holds the model`).toBeGreaterThan(0.05);
    expect(tile.modelBox).not.toBeNull();
  });
  sheet.tiles.forEach((a, i) =>
    sheet.tiles.slice(i + 1).forEach((b) => {
      const apart = a.content.x + a.content.w <= b.content.x || b.content.x + b.content.w <= a.content.x || a.content.y + a.content.h <= b.content.y || b.content.y + b.content.h <= a.content.y;
      expect(apart, 'tiles do not overlap').toBe(true);
    }),
  );
  expect(sheet.modelPixelsOutsideTiles).toBe(0); // between and around the tiles the sheet is the snapshot background
}

test('custom R9 R11 a two-tile core sheet is drawn where fitSheet put the tiles, and each tile holds its own view', async ({ page }) => {
  test.setTimeout(240_000);
  const summary = await page.evaluate(() => window.harness.captureSheetFixture());
  expect(summary.errorCode).toBeUndefined();
  const sheet = summary.twoTile!;
  expect(sheet.kind).toBe('core');
  expect(sheet.cameraNames).toHaveLength(2);
  expect(sheet.tiles).toHaveLength(2);
  expectSheetFollowsItsFit(sheet, 0);
  // a trimmed core tile is filled by the silhouette: it reaches the tile edge on at least one axis
  for (const tile of sheet.tiles) {
    const box = tile.modelBox!;
    const fillsWidth = (box.maxX - box.minX + 1) / tile.content.w;
    const fillsHeight = (box.maxY - box.minY + 1) / tile.content.h;
    expect(Math.max(fillsWidth, fillsHeight)).toBeGreaterThan(0.9);
  }
  // front and right are different views: with equal tile sizes the pixels differ
  expect(sheet.tilesDiffer).toBe(true);
});

test('custom R10 R11 an aux-grid sheet holds every aux view, untrimmed, on the grid fitAuxGrid chose', async ({ page }) => {
  test.setTimeout(240_000);
  const summary = await page.evaluate(() => window.harness.captureSheetFixture());
  expect(summary.errorCode).toBeUndefined();
  const sheet = summary.auxGrid!;
  expect(summary.auxCount).toBeGreaterThanOrEqual(10); // minAux forces at least 10 aux views
  expect(sheet.kind).toBe('aux');
  expect(sheet.arrangement).toBe('grid');
  expect(sheet.tiles).toHaveLength(summary.auxCount!); // none dropped
  expect(new Set(sheet.cameraNames).size).toBe(summary.auxCount);
  expectSheetFollowsItsFit(sheet, 1);
  // an aux tile is the whole square frustum, so every tile is square
  for (const tile of sheet.tiles) expect(tile.content.w).toBe(tile.content.h);
});

import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R9 the atlas PNG of T is square at the requested size with one crop rect per camera', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.ok).toBe(true);
  expect(summary.pngWidth).toBe(2048);
  expect(summary.pngHeight).toBe(2048);
  expect(summary.cameraCount).toBe(6 + (summary.auxCount ?? 0));
  expect(summary.cropRectsInsideAtlas).toBe(true);
});

test('R49 the returned layout puts the model in every tile and leaves tile gaps untouched', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.tileModelFractions?.filter((fraction) => fraction <= 0.02)).toEqual([]);
  expect(summary.nonBackgroundOutsideTiles).toBe(0);
  expect(summary.coreTilePx?.[0]).toBeGreaterThan(summary.coreTilePx?.[2] ?? 0);
  expect(summary.coreTilePx?.[2]).toBeGreaterThan(summary.coreTilePx?.[1] ?? 0);
  expect(summary.coreTilePx?.[1]).toBeGreaterThan(summary.coreTilePx?.[4] ?? 0);
});

test('R10 snapshots are untextured grey on a uniform opaque background', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.nonGreyPixels).toBe(0);
  expect(summary.backgroundPixel).toEqual([0x30, 0x30, 0x30, 255]);
  expect(summary.minAlpha).toBe(255);
});

test('R9 a 1K atlas also works and cameras keep their order: core 0-5 then aux', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 1024));
  expect(summary.ok).toBe(true);
  expect(summary.pngWidth).toBe(1024);
  expect(summary.cameraIdsInOrder).toBe(true);
});

test('R15 captureAtlas returns aborted when cancelled', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048, true));
  expect(summary.ok).toBe(false);
  expect(summary.errorCode).toBe('aborted');
});

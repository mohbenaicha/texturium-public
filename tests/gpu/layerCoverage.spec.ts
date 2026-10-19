import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('mode R16 the layer coverage material shows what the layer sees at one brightness, whatever its value, and holds no memory of its own', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.layerCoverageFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.centreWhite).toBe(true);
  expect(result.onlyBlackOrWhite).toBe(true);
  expect(result.whiteOutsideSilhouettePx).toBe(0);
  expect(result.whitePx).toBeGreaterThan(result.silhouettePx * 0.5);
  expect(result.limbBlackPx).toBeGreaterThan(0);
  expect(result.sameAfterValueChange).toBe(true);
  expect(result.otherLayerDiffers).toBe(true);
  expect(result.sameMaterialTwice).toBe(true);
  expect(result.memoryUnchangedMiB).toBe(true);
});

test('mode R16 a layer coverage material asked for before a context loss shows the same coverage after the rebuild', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.layerCoverageRebuildFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.whiteBefore).toBeGreaterThan(0);
  expect(result.sameImageAfterRebuild).toBe(true);
  expect(result.sameMaterialAfterRebuild).toBe(true);
});

test('mode R16 asking for a layer that does not exist, or after dispose, gives an error instead of a material', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.layerCoverageFixture());
  expect(result.badLayerCode).toBe('internal');
  expect(result.afterDisposeCode).toBe('aborted');
});

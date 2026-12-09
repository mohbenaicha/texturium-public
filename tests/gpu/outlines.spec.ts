import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('engine R10 outlines: on a real GPU the grey render gains dark lines on the model only, with the same silhouette', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.compareOutlineRender('kroot_elder_1model.glb', 1024));
  expect(result.errorMessage).toBeUndefined();
  expect(result.modelPixels).toBeGreaterThan(100_000);
  expect(result.changedBackgroundPixels).toBe(0);
  expect(result.silhouettePixels).toBeGreaterThan(2_000);
  expect(result.creasePixels).toBeGreaterThan(500);
  // lines are thin: they cover a small part of the model, and every other model pixel is the grey render's
  expect((result.silhouettePixels + result.creasePixels) / result.modelPixels).toBeLessThan(0.15);
  expect(result.otherChangedPixels).toBe(0);
});

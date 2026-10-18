import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R37 the packed 8-bit fallback gives the same core depth maps as the float target (within 1e-6, same background)', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.compareDepthStorage(256));
  expect(result.ok).toBe(true);
  expect(result.layerCount).toBe(6);
  expect(result.coveredTexels ?? 0).toBeGreaterThan(10_000); // the sphere really is in the depth maps
  expect(result.maxAbsDifference ?? 1).toBeLessThan(1e-6);
  expect(result.backgroundMismatches).toBe(0);
});

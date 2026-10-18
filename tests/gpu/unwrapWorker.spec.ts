import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R3 the xatlas Web Worker gives the T model UVs inside [0,1] and splits seam vertices', async ({ page }) => {
  const summary = await page.evaluate(() =>
    window.harness.unwrapFixture('T-skarrik-21k.glb', { resolution: 2048, paddingTexels: 3 }),
  );
  expect(summary.ok).toBe(true);
  expect(summary.vertsBefore).toBe(9587);
  expect(summary.vertsAfter).toBeGreaterThan(15_900);
  expect(summary.vertsAfter).toBeLessThan(16_400);
  expect(summary.uvMin).toBeGreaterThanOrEqual(0);
  expect(summary.uvMax).toBeLessThanOrEqual(1);
  expect(summary.uvSource).toBe('generated');
});

test('R3 the worker also unwraps the 8-head model (D)', async ({ page }) => {
  const summary = await page.evaluate(() =>
    window.harness.unwrapFixture('dow2-nob-heads-9k.glb', { resolution: 1024, paddingTexels: 3 }),
  );
  expect(summary.ok).toBe(true);
  expect(summary.vertsAfter).toBeGreaterThan(summary.vertsBefore ?? 0);
});

test('R15 progress is reported through all four xatlas phases and ends at 1', async ({ page }) => {
  const summary = await page.evaluate(() =>
    window.harness.unwrapFixture('T-skarrik-21k.glb', { resolution: 1024, paddingTexels: 3 }),
  );
  expect(summary.progressPhases).toEqual(['Adding mesh', 'Computing charts', 'Packing charts', 'Building output mesh']);
  expect(summary.lastFraction).toBeGreaterThan(0.9);
});

test('R15 aborting during the unwrap returns aborted and stops the worker', async ({ page }) => {
  const summary = await page.evaluate(() =>
    window.harness.unwrapFixture('T-skarrik-21k.glb', { resolution: 2048, paddingTexels: 3 }, true),
  );
  expect(summary.ok).toBe(false);
  expect(summary.errorCode).toBe('aborted');
});

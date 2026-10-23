import { expect, test } from '@playwright/test';

test('A7 harness page loads and reports WebGL2 with float render targets', async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const probe = await page.evaluate(() => window.harness.probeGpu());
  expect(probe.hasWebGl2).toBe(true);
  expect(probe.hasColorBufferFloat).toBe(true);
});

test('R37 checkGpuSupport accepts a real three.js renderer on this GPU', async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const support = await page.evaluate(() => window.harness.checkRealRendererSupport());
  expect(support.ok).toBe(true);
  expect(support.floatTargets).toBe('ext');
  expect(support.maxTextureSize).toBeGreaterThanOrEqual(4096);
});

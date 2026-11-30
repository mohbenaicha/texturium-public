import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('bas-relief R6 the shader mapping of a relief view agrees with the CPU mapping, viewWorldAt undoing it', async ({ page }) => {
  const { gpu, cpu } = await page.evaluate(() => window.harness.reliefMappingFixture());
  const names = ['ray x', 'ray y', 'ray z', 'cosine', 'image x', 'image y', 'depth', 'pixel width', 'world x', 'world y', 'world z', 'depth slope'];
  cpu.forEach((expected, point) => {
    expected.forEach((value, i) => expect(Math.abs(gpu[point]![i]! - value), `point ${point} ${names[i]}`).toBeLessThan(2e-5));
  });
  // The points are far enough off the axis that an orthographic ray (0, 0, -1) would not pass.
  expect(Math.abs(cpu[1]![0]!)).toBeGreaterThan(0.1);
});

test('bas-relief R13 a surface seen head on by a relief view passes its own depth test, on the axis and on an edge ray', async ({ page }) => {
  const results = await page.evaluate(() => window.harness.reliefDepthFixture());
  for (const result of results) {
    expect(result.mapTexels, result.patch).toBeGreaterThan(4);
    expect(result.offPatchMax, result.patch).toBeLessThan(1e-3);
    expect(result.probeTexels, result.patch).toBeGreaterThan(1000);
    expect(result.fullySeen, result.patch).toBe(result.probeTexels);
  }
  // On the edge ray the surface is oblique to the axis, so only the slope term lets it pass.
  expect(results[1]!.fullySeenWithoutSlope).toBeLessThan(results[1]!.probeTexels);
});

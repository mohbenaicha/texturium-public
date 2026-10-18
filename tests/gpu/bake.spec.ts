import { expect, test } from '@playwright/test';

const MODELS = ['T-skarrik-21k.glb', 'kroot_elder_1model.glb'] as const;
const SIZE = 2048;

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

for (const model of MODELS) {
  test(`R30 ${model}: bake hash is stable across runs and every mesh texel is covered or filled`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.pixelCount).toBe(SIZE * SIZE);
    expect(result.hashFirst).toBe(result.hashSecond);
    expect(result.unfilledPct).toBe(0);
    expect(result.coveredPct ?? 0).toBeGreaterThan(50);
    expect(result.coveredPct! + result.filledPct!).toBeCloseTo(100, 1);
  });

  test(`R31 ${model}: the same resources bake again, a changed layer value changes the result and neutral values give the first hash back`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.hashAfterEdit).not.toBe(result.hashFirst);
    expect(result.hashAfterReset).toBe(result.hashFirst);
  });

  test(`R36 ${model}: after the bakes the ledger is back to its steady entries and the bake peak is two RGBA8 images`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.ledgerAfter).toEqual(result.ledgerBefore);
    expect(Object.keys(result.ledgerAfter ?? {}).some((entry) => entry.startsWith('bake'))).toBe(false);
    expect(result.bakePeakExtraBytes).toBe(SIZE * SIZE * 4 * 2);
  });

  test(`R35 ${model}: once the GPU has them, the depth, reach and atlas pixels are no longer held in CPU memory`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.bakeFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.cpuCopiesReleased).toBe(true);
  });

  test(`R33 ${model}: the live blend and the baked texel agree (mean <= 2/255 per channel, 95% of points within 8/255)`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.compareBakeToPreview(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.samples ?? 0).toBeGreaterThan(20_000);
    expect(result.meanAbsDiff ?? 255).toBeLessThanOrEqual(2);
    expect(result.fractionWithin8 ?? 0).toBeGreaterThanOrEqual(0.95);
  });

  test(`R32 ${model}: debug projection is pure black or white, holds one coverage texture and frees it`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.coverageFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    expect(result.debugOnlyBlackOrWhite).toBe(true);
    expect(result.debugResidentBytes).toBe(SIZE * SIZE); // one R8 texture
    expect(result.debugFreedBytes).toBe(0);
    // One camera at a time: the depth render target (RGBA32F or RGBA8) and the depth buffer are the largest transients.
    const t = result.mapSizePx ?? 0;
    expect(result.debugPeakExtraBytes ?? Infinity).toBeLessThanOrEqual(SIZE * SIZE + 20 * t * t);
  });

  test(`R33 ${model}: the coverage mask matches the debug projection and aux cameras add coverage`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await page.evaluate(([name, size]) => window.harness.coverageFixture(name as string, 8, size as number), [model, SIZE]);
    expect(result.ok).toBe(true);
    for (const agreement of result.viewAgreement ?? []) expect(agreement).toBeGreaterThanOrEqual(0.99);
    expect(result.coreOutsideFull).toBe(0);
    expect(result.fullPct ?? 0).toBeGreaterThan(result.corePct ?? 100);
    expect(result.corePct ?? 0).toBeGreaterThan(30);
  });
}

test('R30 T: a 4096 bake works and the island borders are dilated', async ({ page }) => {
  test.setTimeout(300_000);
  const result = await page.evaluate(() => window.harness.bakeFixture('T-skarrik-21k.glb', 8, 4096));
  expect(result.ok).toBe(true);
  expect(result.pixelCount).toBe(4096 * 4096);
  expect(result.unfilledPct).toBe(0);
  expect(result.opaqueCount ?? 0).toBeGreaterThan(result.meshTexels ?? Infinity); // dilation adds texels around the islands
  expect(result.opaqueCount ?? 4096 * 4096).toBeLessThan(4096 * 4096); // but not the whole image
  expect(result.bakePeakExtraBytes).toBe(4096 * 4096 * 4 * 2);
});

test('R30 dilation: each empty texel within 2 of a filled one takes the mean of the filled texels in its 5x5 window', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.dilateFixture());
  expect(result.ok).toBe(true);
  const texel = (x: number, y: number): number[] => result.pixels.slice((y * 16 + x) * 4, (y * 16 + x) * 4 + 4);
  expect(texel(8, 8)).toEqual([255, 0, 0, 255]); // filled texels stay
  expect(texel(9, 8)).toEqual([0, 0, 255, 255]);
  expect(texel(6, 8)).toEqual([255, 0, 0, 255]); // only the red texel is in its window
  expect(texel(11, 8)).toEqual([0, 0, 255, 255]); // only the blue texel is in its window
  const both = texel(7, 8); // both are in its window
  expect(Math.abs(both[0]! - 127.5)).toBeLessThanOrEqual(1);
  expect(Math.abs(both[2]! - 127.5)).toBeLessThanOrEqual(1);
  expect(both[3]).toBe(255);
  expect(texel(3, 8)[3]).toBe(0); // five texels away: untouched
  expect(texel(0, 0)).toEqual([0, 0, 0, 0]);
  expect(result.ledgerAfter).toEqual({});
});

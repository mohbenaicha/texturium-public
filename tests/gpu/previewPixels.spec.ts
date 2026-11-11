import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'previewPixelsFixture' in window.harness);
});

const near = (pixel: number[], expected: number[], slack = 2): boolean => pixel.every((value, i) => Math.abs(value - expected[i]!) <= slack);

test('preview pixels on the GPU (R16, R18, R25, R52)', async ({ page }) => {
  const r = await page.evaluate(() => window.harness.previewPixelsFixture()) as {
    roughFlat: number[];
    roughFallback: number[];
    normalFlat: number[];
    albedoFlat: number[];
    litPlain: number[];
    litMasked: number[];
    litMaskedOff: number[];
    contextWasLost: boolean;
    contextLossChangedPixels: number;
    missingHeightChangedPixels: number;
    heightMovedPixels: number;
  };
  expect(near(r.roughFlat, [200, 200, 200]), `R52 the Rough view shows the stored value, got ${r.roughFlat}`).toBe(true);
  expect(near(r.roughFallback, [128, 128, 128]), `R52 a missing rough map shows the fallback 128, got ${r.roughFallback}`).toBe(true);
  expect(near(r.normalFlat, [128, 128, 255]), `R52 the Normal view shows the stored colour, got ${r.normalFlat}`).toBe(true);
  expect(near(r.albedoFlat, [200, 100, 50]), `R52 the Albedo view shows the stored sRGB colour, got ${r.albedoFlat}`).toBe(true);
  expect(r.litMasked[0]!, `R18 the shaded view with the overlay on shows the palette red, got ${r.litMasked}`).toBeGreaterThan(r.litMasked[1]! + 30);
  expect(r.litPlain[0]!, 'the grey albedo has no red tint').toBeLessThanOrEqual(r.litPlain[1]! + 2);
  expect(r.litMaskedOff, 'R18 switching the overlay off gives the plain picture back').toEqual(r.litPlain);
  expect(r.contextWasLost, 'the test really lost the context').toBe(true);
  expect(r.contextLossChangedPixels, 'R25 after a context loss and restore the same picture comes back').toBe(0);
  expect(r.missingHeightChangedPixels, 'R16 with no height map the scale, level and contrast move nothing').toBe(0);
  expect(r.heightMovedPixels, 'a height map does displace (the check above can fail)').toBeGreaterThan(0);
});

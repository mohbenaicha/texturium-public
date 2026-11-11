import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'geometryFixture' in window.harness);
});

test('imageops geometry ops on the GPU (R24-R40)', async ({ page }) => {
  const r = await page.evaluate(() => window.harness.geometryFixture());
  expect(r.mirrorLeftHalfMaxDiff, 'R33 out(S-1-x,y) = in(x,y)').toBe(0);
  expect(r.mirrorSelectedUnchangedMaxDiff, 'R33 the selected quadrants are unchanged').toBe(0);
  expect(r.mirrorAroundCornerMaxDiff, 'R32 around: point reflection in the far corner').toBe(0);
  expect(r.mirrorNormalRedSum, 'R34 red flips as 1 - v on a left-right reflection').toBe(255);
  expect(r.mirrorNormalGreenUnchanged, 'R34 green stays on a left-right reflection').toBe(true);
  expect(r.swapMaxDiff, 'R36').toBe(0);
  expect(r.swapTwiceMaxDiff, 'R36 two swaps return the original').toBe(0);
  expect(r.bakeQuadrantsMaxDiff, 'R40 each quadrant is the source at half size').toBeLessThanOrEqual(2);
  expect(r.bakeGreyCheckerValue, 'R4 a grey checker averages to 128 in stored values').toBeGreaterThanOrEqual(126);
  expect(r.bakeGreyCheckerValue).toBeLessThanOrEqual(129);
  expect(r.bakeAlbedoCheckerValue, 'R4 albedo averages in linear light: sRGB 188').toBeGreaterThanOrEqual(186);
  expect(r.bakeAlbedoCheckerValue).toBeLessThanOrEqual(190);
  expect(r.scaleConstantMaxDiff, 'R26 a constant image stays constant').toBeLessThanOrEqual(1);
  expect(r.cropCornerDiff, 'R30 the crop corner is the result corner').toBeLessThanOrEqual(2);
  expect(r.scaleNormalLengthError, 'R27 scaled normal vectors have length 1').toBeLessThanOrEqual(0.02);
  expect(r.tooLargeRefused, 'R24').toBe(true);
  expect(r.poolLiveAfter, 'R7 no target left leased').toBe(0);
});

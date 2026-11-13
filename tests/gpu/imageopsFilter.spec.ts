import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'filterFixture' in window.harness);
});

test('imageops filters on the GPU (R4-R7, R15, R20-R22)', async ({ page }) => {
  const r = await page.evaluate(() => window.harness.filterFixture());
  for (const [kind, diff] of Object.entries(r.identityMaxDiff)) expect(diff, `R15 identity at defaults: ${kind}`).toBe(0);
  for (const [name, diff] of Object.entries(r.toneMaxDiff)) expect(diff, `R20 ${name} matches its formula`).toBeLessThanOrEqual(1);
  expect(r.normalizeSpan[0], 'R20 normalise reaches 0').toBeLessThanOrEqual(1);
  expect(r.normalizeSpan[1], 'R20 normalise reaches 255').toBeGreaterThanOrEqual(254);
  expect(r.normalizeFlatChanged, 'R20 a flat map is unchanged by normalise').toBe(false);
  expect(r.albedoExposure, 'R4 exposure +1 on sRGB 128 in linear light').toBeGreaterThanOrEqual(173);
  expect(r.albedoExposure).toBeLessThanOrEqual(176);
  expect(r.albedoSaturationSpread, 'saturation 0 removes colour').toBeLessThanOrEqual(1);
  expect(r.albedoHueMoved, 'hue 180 moves red toward cyan').toBe(true);
  expect(r.albedoTemperatureWarm, 'temperature > 0 warms').toBe(true);
  expect(r.chainedMaxDiff, 'R20 passes chain: blur then sharpen').toBeLessThanOrEqual(2);
  expect(r.tileSafeMaxDiff, 'R6 a feature across the edge filters like one in the middle').toBeLessThanOrEqual(1);
  expect(r.previewScaleMeanDiff, 'R21 preview at P matches Apply scaled to P').toBeLessThanOrEqual(4);
  expect(r.poolGrowth, 'R7 the pool does not grow after the first preview').toBe(0);
  expect(r.poolLiveAfterClose, 'R7 closing the session returns every target').toBe(0);
  expect(r.normalLengthError, 'R22 denoised normals have length 1').toBeLessThanOrEqual(0.02);
  expect(r.normalMinZ, 'R22 z >= 0').toBeGreaterThanOrEqual(0);
  expect(r.mixin.rightBrighterRed, 'R83 an albedo brightening to the right tilts the normal toward -x').toBeLessThan(120);
  expect(r.mixin.downBrighterGreen, 'R83 an albedo brightening downward tilts the normal up the picture (green up)').toBeGreaterThan(136);
  expect(r.mixin.uniformMaxDiff, 'R83 a uniform albedo changes nothing').toBeLessThanOrEqual(1);
  expect(r.mixin.zeroMaxDiff, 'R82 amount 0 changes nothing').toBe(0);
  expect(r.mixin.lengthError, 'R83 the mixed normal has length 1').toBeLessThanOrEqual(0.02);
  expect(r.mixin.poolLiveAfterClose, 'R84 closing returns every target').toBe(0);
});

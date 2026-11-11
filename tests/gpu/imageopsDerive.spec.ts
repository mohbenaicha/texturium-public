import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'deriveFixture' in window.harness);
});

test('imageops AO and ORM pack on the GPU (R41, R42, R46, R47)', async ({ page }) => {
  const r = await page.evaluate(() => window.harness.deriveFixture());
  expect(r.flatHeightMin, 'R41 a flat height map gives 255 everywhere').toBe(255);
  expect(r.squareTopValue, 'R41 the top of the raised square stays 255').toBe(255);
  expect(r.squareBesideBase, 'R41 texels just outside the base are below 255').toBeLessThan(255);
  expect(r.squareMaxDiff, 'R41 within 2 of the CPU formula').toBeLessThanOrEqual(2);
  expect(r.flatNormalMin, 'R42 a flat normal map gives 255 everywhere').toBe(255);
  expect(r.curvedNormalDarker, 'R42 a bump darkens its surroundings').toBe(true);
  expect(r.ormMaxDiff, 'R46 the pack equals the three red channels with alpha 255').toBe(0);
  expect(r.ormConstant, 'R47 constants 10, 20, 30 pack to (10, 20, 30, 255)').toEqual([10, 20, 30, 255]);
  expect(r.ormDefaults.slice(3), 'R46 a missing ao reads 255, a missing metal 0; rough keeps its value').toEqual([255, 20, 0, 255]);
  expect(r.ormNoneIsNull, 'R46 with none of the three there is no pack').toBe(true);
  expect(r.poolLive, 'R7 nothing left leased').toBe(0);
});

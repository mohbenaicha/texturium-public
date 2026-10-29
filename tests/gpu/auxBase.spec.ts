import { expect, test } from '@playwright/test';

const encode = (linear: number): number => 255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055);
const RED = [255, 0, 0];
const BLUE = [0, 0, 255];
const GREEN = [0, 255, 0];
const GREY = [128, 128, 128];

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R16 T: one aux base stays resident after set entry and every transient is freed (ledger)', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.accumulateAuxFixture('T-skarrik-21k.glb', 8));
  expect(result.ok).toBe(true);
  const auxEntries = Object.keys(result.ledger ?? {}).filter((name) => name.includes('aux'));
  expect(auxEntries).toEqual(['aux base']);
  expect(result.ledger?.['aux base']).toBe((result.sizePx ?? 0) ** 2 * 8); // RGBA16F
});

test('R16 T: the base holds sum(w c) and sum(w) with a fixed weight of 0.01 at most per accumulated view', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.accumulateAuxFixture('T-skarrik-21k.glb', 8));
  expect(result.ok).toBe(true);
  expect(result.nonEmptyPct ?? 0).toBeGreaterThan(5);
  expect(result.maxWeight ?? 0).toBeGreaterThan(0.004); // some texel faces an aux camera head on
  expect(result.maxWeight ?? 1).toBeLessThanOrEqual(0.01 * (result.accumulatedCount ?? 0) * 1.01);
  expect(result.minGreenRatio ?? 0).toBeGreaterThan(0.98); // solid green aux tiles stay green after weighting
  expect(result.maxOtherRatio ?? 1).toBeLessThan(0.01);
});

test('R17 T: 1 of the 8 aux views is skipped and core views never appear in the skip list', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.accumulateAuxFixture('T-skarrik-21k.glb', 8));
  expect(result.auxCameraCount).toBe(8);
  expect(result.views).toHaveLength(8);
  expect(result.views?.every((view) => view.cameraId.startsWith('aux-'))).toBe(true);
  expect(result.views?.filter((view) => view.skipped)).toHaveLength(1);
  for (const view of result.views ?? []) expect(view.skipped).toBe(view.alreadyCoveredPct > 99);
});

test('R17 K: none of the 8 aux views is skipped', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.accumulateAuxFixture('kroot_elder_1model.glb', 8));
  expect(result.auxCameraCount).toBe(8);
  expect(result.views?.filter((view) => view.skipped)).toHaveLength(0);
});

test('R42 with no adjustment the aux view adds its 0.01 weight to the core blend (red Front, green aux, looking at Front)', async ({ page }) => {
  const result = await page.evaluate(
    (colours) => window.harness.blendSphere({ azimuthDeg: 0, tileColours: colours, auxColour: [0, 255, 0] }),
    [RED, GREY, GREY, GREY, GREY, GREY],
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  const aux = 0.01 / 1.01; // Front weight cos = 1, aux weight 0.01
  expect(Math.abs((result.pixel?.[0] ?? 0) - encode(1 - aux))).toBeLessThanOrEqual(1.5);
  expect(Math.abs((result.pixel?.[1] ?? 0) - encode(aux))).toBeLessThanOrEqual(1.5);
});

test('R42 lowering the only layer that covers a texel leaves the colour unchanged (rho scaling)', async ({ page }) => {
  const colours = [RED, GREY, GREY, GREY, GREY, GREY];
  const base = await page.evaluate((c) => window.harness.blendSphere({ azimuthDeg: 0, tileColours: c, auxColour: [0, 255, 0] }), colours);
  const lowered = await page.evaluate(
    (c) => window.harness.blendSphere({ azimuthDeg: 0, tileColours: c, auxColour: [0, 255, 0], layerValues: { 0: 0.2 } }),
    colours,
  );
  expect(base.ok).toBe(true);
  expect(lowered.ok).toBe(true);
  expect(base.pixel).toHaveLength(3);
  expect(lowered.pixel).toHaveLength(3);
  for (let channel = 0; channel < 3; channel += 1) expect(Math.abs((lowered.pixel?.[channel] ?? 0) - (base.pixel?.[channel] ?? 0))).toBeLessThanOrEqual(1.5);
});

test('R42 when every covering core layer is at 0 the aux base shows', async ({ page }) => {
  const result = await page.evaluate(
    (c) => window.harness.blendSphere({ azimuthDeg: 0, tileColours: c, auxColour: [0, 255, 0], layerValues: { 0: 0 } }),
    [RED, GREY, GREY, GREY, GREY, GREY],
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toEqual(GREEN);
});

test('R42 with two overlapping layers the aux share follows the unadjusted weights (rho = sum(G m) / sum(G))', async ({ page }) => {
  // 45 degrees, edge taper off: Front red and Right blue each have G = cos(45) = 0.7071. Right at 0 gives rho = 0.5.
  const result = await page.evaluate(
    (c) => window.harness.blendSphere({ azimuthDeg: 45, tileColours: c, auxColour: [0, 255, 0], layerValues: { 1: 0 }, taperWidthPx: 1e-6 }),
    [RED, BLUE, GREY, GREY, GREY, GREY],
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  const front = Math.cos(Math.PI / 4);
  const denominator = front + 0.5 * 0.01;
  expect(Math.abs((result.pixel?.[0] ?? 0) - encode(front / denominator))).toBeLessThanOrEqual(1.5);
  expect(Math.abs((result.pixel?.[1] ?? 0) - encode((0.5 * 0.01) / denominator))).toBeLessThanOrEqual(1.5);
  expect(result.pixel?.[2]).toBe(0);
});

import { expect, test } from '@playwright/test';

const encode = (linear: number): number => 255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055);
const decode = (byte: number): number => ((byte / 255) <= 0.04045 ? byte / 255 / 12.92 : ((byte / 255 + 0.055) / 1.055) ** 2.4);

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R13 R19 a white Front and black Right blended 50/50 give the linear-light mean written back as sRGB (188, not 128)', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({ azimuthDeg: 45, tileColours: [[255, 255, 255], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  for (const channel of result.pixel ?? []) expect(Math.abs(channel - encode(0.5))).toBeLessThanOrEqual(1.5);
});

test('R19 midtone input colours are decoded from sRGB before blending (Front (128, 64, 200) with black Right gives half their linear value)', async ({ page }) => {
  const front = [128, 64, 200];
  const result = await page.evaluate(
    (c) => window.harness.blendSphere({ azimuthDeg: 45, tileColours: [c, [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
    front,
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  front.forEach((byte, channel) => expect(Math.abs((result.pixel?.[channel] ?? -99) - encode(0.5 * decode(byte)))).toBeLessThanOrEqual(1.5));
});

test('R13 the blend equals sum(w c) / sum(w) with w = cos^4 and a 75 degree cutoff (red Front, green Right, 20 degrees)', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({ azimuthDeg: 20, tileColours: [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255]] }),
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  const radians = Math.PI / 180;
  const wFront = Math.cos(20 * radians) ** 4;
  const wRight = Math.cos(70 * radians) ** 4; // 70 degrees is inside the 75 degree cutoff
  const expectedRed = encode(wFront / (wFront + wRight));
  const expectedGreen = encode(wRight / (wFront + wRight));
  expect(Math.abs((result.pixel?.[0] ?? 0) - expectedRed)).toBeLessThanOrEqual(1.5);
  expect(Math.abs((result.pixel?.[1] ?? 0) - expectedGreen)).toBeLessThanOrEqual(1.5);
  expect(result.pixel?.[2]).toBe(0); // the Back and Left layers face away, Top and Bottom are past the cutoff
  expect(decode(result.pixel?.[1] ?? 0)).toBeGreaterThan(0);
});

test('R13 a layer past the 75 degree cutoff adds nothing (green Right at 80 degrees from the view)', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({ azimuthDeg: 10, tileColours: [[255, 0, 0], [0, 255, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  expect(result.pixel?.[1]).toBe(0); // Right is 80 degrees from the view and cos(80) < cos(75)
  expect(result.pixel?.[0]).toBe(255);
});

test('R20 a layer value of 0 gives the same output as removing that layer', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({
      azimuthDeg: 45,
      tileColours: [[255, 255, 255], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
      layerValues: { 1: 0 },
    }),
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  for (const channel of result.pixel ?? []) expect(Math.abs(channel - 255)).toBeLessThanOrEqual(1);
});

test('R21 the defaults are v 0.5 for every layer, sharpness 4 and a 75 degree cutoff', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({ azimuthDeg: 45, tileColours: [[255, 255, 255], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
  );
  expect(result.layerValues).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  expect(result.sharpness).toBe(4);
  expect(result.cutoffDegrees).toBeCloseTo(75, 6);
});

test('R40 the shader and the CPU edge profile agree within 1e-3', async ({ page }) => {
  const samples: [number, number][] = [];
  for (const v of [0, 0.1, 0.3, 0.5, 0.7, 0.9, 1]) for (const r of [0, 3, 12, 40, 82, 150]) samples.push([v, r]);
  const result = await page.evaluate((s) => window.harness.edgeProfileOnGpu(s, 82), samples);
  expect(result.gpu).toHaveLength(samples.length);
  result.gpu.forEach((value, i) => expect(Math.abs(value - result.cpu[i]!)).toBeLessThan(1e-3));
});

for (const [fileName, tolerance] of [['T-skarrik-21k.glb', 2], ['kroot_elder_1model.glb', 2], ['dow2-nob-heads-9k.glb', 6]] as const) {
  test(`R14 ${fileName}: texel visibility from the depth test matches triangle-id visibility within ${tolerance} points`, async ({ page }) => {
    const result = await page.evaluate((name) => window.harness.measureVisibility(name), fileName);
    expect(result.ok).toBe(true);
    expect(Math.abs((result.depthTestPct ?? 0) - (result.triangleIdPct ?? 100))).toBeLessThanOrEqual(tolerance);
  });
}

test('R15 T: the edge shrink lowers core texel coverage and never raises it', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.measureVisibility('T-skarrik-21k.glb'));
  expect(result.withReachPct ?? 100).toBeLessThan(result.depthTestPct ?? 0);
});

test('R44 T: the ledger holds the reach maps at 6*t^2 bytes, plus depth maps and the core atlas', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.measureVisibility('T-skarrik-21k.glb'));
  const t = result.mapSizePx ?? 0;
  expect(t).toBe(Math.round(0.4 * 2048));
  expect(result.ledger?.['reach maps']).toBe(6 * t * t);
  expect(result.ledger?.['depth maps']).toBe(6 * t * t * 4);
  expect(result.ledger?.['core atlas']).toBeGreaterThan(6 * t * t * 4);
});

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

const TILES_20_DEGREES = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [0, 255, 255], [255, 0, 255]];

test('R13 the blend equals sum(w c) / sum(w) with w = cos and a 75 degree cutoff once the edge taper is off (red Front, green Right, 20 degrees)', async ({ page }) => {
  const result = await page.evaluate(
    (tiles) => window.harness.blendSphere({ azimuthDeg: 20, tileColours: tiles, taperWidthPx: 1e-6 }),
    TILES_20_DEGREES,
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  const radians = Math.PI / 180;
  const wFront = Math.cos(20 * radians);
  const wRight = Math.cos(70 * radians); // 70 degrees is inside the 75 degree cutoff
  const expectedRed = encode(wFront / (wFront + wRight));
  const expectedGreen = encode(wRight / (wFront + wRight));
  expect(Math.abs((result.pixel?.[0] ?? 0) - expectedRed)).toBeLessThanOrEqual(1.5);
  expect(Math.abs((result.pixel?.[1] ?? 0) - expectedGreen)).toBeLessThanOrEqual(1.5);
  expect(result.pixel?.[2]).toBe(0); // the Back and Left layers face away, Top and Bottom are past the cutoff
  expect(decode(result.pixel?.[1] ?? 0)).toBeGreaterThan(0);
});

test('R13 the edge taper lowers the weight of a layer seen near its own edge (green Right at 70 degrees counts for less)', async ({ page }) => {
  const [flat, tapered] = await page.evaluate(
    (tiles) =>
      Promise.all([
        window.harness.blendSphere({ azimuthDeg: 20, tileColours: tiles, taperWidthPx: 1e-6 }),
        window.harness.blendSphere({ azimuthDeg: 20, tileColours: tiles }),
      ]),
    TILES_20_DEGREES,
  );
  expect(flat?.ok && tapered?.ok).toBe(true);
  expect(tapered?.pixel?.[1] ?? 255).toBeLessThan((flat?.pixel?.[1] ?? 0) - 5);
  expect(tapered?.pixel?.[0] ?? 0).toBeGreaterThan(flat?.pixel?.[0] ?? 255);
});

test('R13 the shader and the CPU edge taper agree within 1e-3', async ({ page }) => {
  const reaches = [0, 1, 20, 41, 82, 120, 163, 164, 255];
  const result = await page.evaluate((r) => window.harness.edgeTaperOnGpu(r, 164), reaches);
  expect(result.gpu).toHaveLength(reaches.length);
  result.gpu.forEach((value, i) => expect(Math.abs(value - result.cpu[i]!)).toBeLessThan(1e-3));
});

test('R13 R15 there is no 75 degree cutoff: a layer at 80 degrees still adds its small cos weight (green Right at 80 degrees from the view)', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({ azimuthDeg: 10, taperWidthPx: 1e-6, tileColours: [[255, 0, 0], [0, 255, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toHaveLength(3);
  expect(result.pixel?.[1]).toBeGreaterThan(0); // Right is 80 degrees from the view: a small weight, not a cut
  expect(result.pixel?.[0]).toBeLessThan(255);
  expect(result.pixel?.[0]).toBeGreaterThan(result.pixel?.[1] ?? 0); // Front still dominates
});

const RED_FRONT_BLUE_RIGHT = [[255, 0, 0], [0, 0, 255], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]];

test('R52 a layer at value 1 takes the texel outright although another layer overlaps it (red Front over blue Right, 45 degrees)', async ({ page }) => {
  const result = await page.evaluate(
    (tiles) => window.harness.blendSphere({ azimuthDeg: 45, tileColours: tiles, layerValues: { 0: 1 } }),
    RED_FRONT_BLUE_RIGHT,
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toEqual([255, 0, 0]);
});

test('R52 the same holds for the other layer (blue Right at value 1 over red Front)', async ({ page }) => {
  const result = await page.evaluate(
    (tiles) => window.harness.blendSphere({ azimuthDeg: 45, tileColours: tiles, layerValues: { 1: 1 } }),
    RED_FRONT_BLUE_RIGHT,
  );
  expect(result.ok).toBe(true);
  expect(result.pixel).toEqual([0, 0, 255]);
});

test('R52 below the exclusive range the layers still blend (value 0.9 on Front leaves blue in the pixel), and inside it blue falls away gradually', async ({ page }) => {
  const blueAt = async (value: number): Promise<number> => {
    const result = await page.evaluate(
      ([tiles, v]) => window.harness.blendSphere({ azimuthDeg: 45, tileColours: tiles as number[][], layerValues: { 0: v as number } }),
      [RED_FRONT_BLUE_RIGHT, value] as const,
    );
    expect(result.ok).toBe(true);
    return result.pixel?.[2] ?? -1;
  };
  const [at09, at095, at1] = [await blueAt(0.9), await blueAt(0.95), await blueAt(1)];
  expect(at09).toBeGreaterThan(0);
  expect(at095).toBeLessThan(at09);
  expect(at095).toBeGreaterThan(at1);
  expect(at1).toBe(0);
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

test('R21 the defaults are v 0.5 for every layer, sharpness 1 and no angular cutoff (facing test cos > 0)', async ({ page }) => {
  const result = await page.evaluate(() =>
    window.harness.blendSphere({ azimuthDeg: 45, tileColours: [[255, 255, 255], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]] }),
  );
  expect(result.layerValues).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  expect(result.sharpness).toBe(1);
  expect(result.cutoffDegrees).toBeCloseTo(90, 6); // cos > 0 only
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

test('R15 T: the reach map drops no core texel: coverage with it equals the plain depth-test coverage', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.measureVisibility('T-skarrik-21k.glb'));
  expect(result.withReachPct).toBe(result.depthTestPct);
});

test('R44 T: the ledger holds the reach maps at 6*t^2 bytes, plus depth maps and the core atlas', async ({ page }) => {
  const result = await page.evaluate(() => window.harness.measureVisibility('T-skarrik-21k.glb'));
  const t = result.mapSizePx ?? 0;
  expect(t).toBe(Math.round(0.4 * 2048));
  expect(result.ledger?.['reach maps']).toBe(6 * t * t);
  expect(result.ledger?.['depth maps']).toBe(6 * t * t * 4);
  expect(result.ledger?.['core atlas']).toBeGreaterThan(6 * t * t * 4);
});

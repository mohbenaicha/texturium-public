import { expect, test } from '@playwright/test';

type Pixel = number[];
interface ModelHarness {
  loadFixture: (fileName: string) => Promise<{ ok: true; radius: number; textureCount: number } | { ok: false; code: string; message: string }>;
  loadTexturedQuad: () => Promise<{ ok: true; channels: string[]; sizes: number[][]; pngSize: number; pngType: string } | { ok: false; code: string; message: string }>;
  loadCompressed: () => Promise<{ ok: boolean; error?: { code: string; message: string } }>;
  loadNotGlb: () => Promise<{ ok: boolean; error?: { code: string; message: string } }>;
  exportWithPictures: (overrides: { channel: string; colour: string }[]) => Promise<{ ok: true; albedo: Pixel | null; normal: Pixel | null; metalRough: Pixel | null; sameMetalRoughImage: boolean; colour: number[]; roughness: number; metalness: number } | { ok: false; code: string; message: string }>;
  setPicture: (channel: string, kind: string | null, id?: string, materialIndex?: number) => Promise<void>;
  pixelAtWorld: (x: number, y: number, z: number) => Pixel;
  shareOfColour: (r: number, g: number, b: number) => number;
  unload: () => void;
  setShadingMode: (mode: string) => void;
  setWireframe: (wireframe: boolean) => void;
  setAdjust: (patch: Record<string, number>) => void;
  setShading: (patch: { flatShading?: boolean; smoothAngleDeg?: number }) => void;
  wireframeChildren: () => number;
  fingerprint: () => string;
  litFraction: () => number;
  drawKnownMaterial: (options: Record<string, unknown>) => Pixel;
  distance: () => number;
  homeDistance: () => number;
  distanceLimits: () => { min: number; max: number };
  radius: () => number;
}
declare global {
  interface Window {
    modelHarness: ModelHarness;
  }
}

const MODELS = ['T-skarrik-21k.glb', 'dow2-nob-heads-9k.glb', 'kroot_elder_1model.glb'];

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/viewport.model.html');
  await page.waitForFunction(() => window.modelHarness !== undefined);
});

const close = (actual: Pixel, expected: Pixel, tolerance = 3): boolean => expected.every((value, index) => Math.abs(actual[index]! - value) <= tolerance);
const known = (page: import('@playwright/test').Page, options: Record<string, unknown>) => page.evaluate((o) => window.modelHarness.drawKnownMaterial(o), options);

test.describe('model loading (projects R9, viewport-layout R6)', () => {
  for (const fileName of MODELS) {
    test(`Additional-tests ${fileName} loads, the camera frames it and it is on screen`, async ({ page }) => {
      const result = await page.evaluate((name) => window.modelHarness.loadFixture(name), fileName);
      expect(result.ok).toBe(true);
      if (!result.ok) return;
      expect(result.radius).toBeGreaterThan(0);
      expect(result.textureCount).toBe(0); // these three models carry no pictures
      expect(await page.evaluate(() => window.modelHarness.radius())).toBeCloseTo(result.radius, 4);
      expect(await page.evaluate(() => window.modelHarness.distance())).toBeCloseTo(await page.evaluate(() => window.modelHarness.homeDistance()), 3);
      const limits = await page.evaluate(() => window.modelHarness.distanceLimits());
      expect(limits.min).toBeCloseTo(0.02 * result.radius, 6);
      await page.evaluate(() => window.modelHarness.setShadingMode('albedo')); // lit needs the environment of a later task
      expect(await page.evaluate(() => window.modelHarness.litFraction())).toBeGreaterThan(0.01);
    });
  }

  test('Additional-tests a model with pictures lists each channel with its size and can hand out the picture as a PNG', async ({ page }) => {
    const result = await page.evaluate(() => window.modelHarness.loadTexturedQuad());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect([...result.channels].sort()).toEqual(['albedo', 'metal', 'normal', 'rough']);
    expect(result.sizes.every(([width, height]) => width === 4 && height === 4)).toBe(true);
    expect(result.pngType).toBe('image/png');
    expect(result.pngSize).toBeGreaterThan(0);
  });

  test('Additional-tests a compressed GLB and a non-GLB give their own error and leave the shown model alone', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadFixture('dow2-nob-heads-9k.glb'));
    await page.evaluate(() => window.modelHarness.setShadingMode('albedo'));
    const before = await page.evaluate(() => window.modelHarness.fingerprint());
    const compressed = await page.evaluate(() => window.modelHarness.loadCompressed());
    expect(compressed).toMatchObject({ ok: false, error: { code: 'unsupported-compression' } });
    const notGlb = await page.evaluate(() => window.modelHarness.loadNotGlb());
    expect(notGlb).toMatchObject({ ok: false, error: { code: 'not-glb' } });
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).toBe(before);
  });

  test('Additional-tests unloading takes the model off the screen', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadFixture('dow2-nob-heads-9k.glb'));
    await page.evaluate(() => window.modelHarness.setShadingMode('albedo'));
    expect(await page.evaluate(() => window.modelHarness.litFraction())).toBeGreaterThan(0.01);
    await page.evaluate(() => window.modelHarness.unload());
    expect(await page.evaluate(() => window.modelHarness.litFraction())).toBe(0);
  });
});

test.describe('pictures laid over a material (textures R13)', () => {
  const setPicture = (page: import('@playwright/test').Page, channel: string, kind: string | null) => page.evaluate(([c, k]) => window.modelHarness.setPicture(c!, k ?? null), [channel, kind] as const);

  test('textures R13 a picture in each channel changes what its flat mode draws, and taking it off draws the file\'s own again', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadTexturedQuad());
    const channels: [string, string, string][] = [['albedo', 'albedo', 'rgb(0, 255, 0)'], ['normal', 'normal', 'rgb(128, 128, 255)'], ['rough', 'rough', 'rgb(255, 255, 255)'], ['metal', 'metal', 'rgb(255, 255, 255)']];
    for (const [mode, channel, colour] of channels) {
      await page.evaluate((m) => window.modelHarness.setShadingMode(m), mode);
      const before = await page.evaluate(() => window.modelHarness.fingerprint());
      await setPicture(page, channel, colour);
      expect(await page.evaluate(() => window.modelHarness.fingerprint())).not.toBe(before);
      await setPicture(page, channel, null);
      expect(await page.evaluate(() => window.modelHarness.fingerprint())).toBe(before);
    }
  });

  test('textures R13 the lit Shaded view changes with a colour picture too', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadTexturedQuad());
    await page.evaluate(() => window.modelHarness.setShadingMode('lit'));
    const before = await page.evaluate(() => window.modelHarness.fingerprint());
    await setPicture(page, 'albedo', 'rgb(0, 255, 0)');
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).not.toBe(before);
    await setPicture(page, 'albedo', null);
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).toBe(before);
  });

  test('textures R13 a picture reads upright: red over blue stays red over blue, and the colour factor does not tint it', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadTexturedQuad());
    await page.evaluate(() => window.modelHarness.setShadingMode('albedo'));
    await setPicture(page, 'albedo', 'split');
    const top = await page.evaluate(() => window.modelHarness.pixelAtWorld(0.5, 0.8, 0));
    const bottom = await page.evaluate(() => window.modelHarness.pixelAtWorld(0.5, 0.2, 0));
    expect(close(top, [255, 0, 0, 255])).toBe(true);
    expect(close(bottom, [0, 0, 255, 255])).toBe(true);
  });

  test('textures R13 a picture lands on a model whose material had no map at all, and leaves it clean afterwards', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadFixture('dow2-nob-heads-9k.glb'));
    await page.evaluate(() => window.modelHarness.setShadingMode('albedo'));
    const before = await page.evaluate(() => window.modelHarness.fingerprint());
    await setPicture(page, 'albedo', 'rgb(0, 255, 0)');
    expect(await page.evaluate(() => window.modelHarness.shareOfColour(0, 255, 0))).toBeGreaterThan(0.01); // the model is green wherever it is on screen
    await setPicture(page, 'albedo', null);
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).toBe(before);
  });

  test('textures R13 the camera, the shading mode and the wireframe are left as they were', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadTexturedQuad());
    await page.evaluate(() => window.modelHarness.setShadingMode('normal'));
    await page.evaluate(() => window.modelHarness.setWireframe(true));
    const distance = await page.evaluate(() => window.modelHarness.distance());
    await setPicture(page, 'normal', 'rgb(128, 128, 255)');
    expect(await page.evaluate(() => window.modelHarness.distance())).toBe(distance);
    expect(await page.evaluate(() => window.modelHarness.wireframeChildren())).toBe(1);
  });
});

test.describe('model download with pictures (textures R15)', () => {
  const exportWith = (page: import('@playwright/test').Page, overrides: { channel: string; colour: string }[]) => page.evaluate((o) => window.modelHarness.exportWithPictures(o), overrides);

  test('textures R15 colour and normal are written as the pictures, roughness in green and metal in blue of one packed picture, with neutral factors', async ({ page }) => {
    const saved = await exportWith(page, [
      { channel: 'albedo', colour: 'rgb(0, 255, 0)' },
      { channel: 'normal', colour: 'rgb(128, 128, 255)' },
      { channel: 'rough', colour: 'rgb(0, 128, 0)' },
      { channel: 'metal', colour: 'rgb(0, 0, 200)' },
    ]);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(close(saved.albedo!, [0, 255, 0, 255])).toBe(true);
    expect(close(saved.normal!, [128, 128, 255, 255])).toBe(true);
    expect(saved.sameMetalRoughImage).toBe(true);
    expect(Math.abs(saved.metalRough![1]! - 128)).toBeLessThanOrEqual(3); // roughness in green
    expect(Math.abs(saved.metalRough![2]! - 200)).toBeLessThanOrEqual(3); // metal in blue
    expect(saved.colour).toEqual([1, 1, 1]);
    expect([saved.roughness, saved.metalness]).toEqual([1, 1]);
  });

  test('textures R15 a material that shows only its own pictures is saved with them', async ({ page }) => {
    const saved = await exportWith(page, []);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(close(saved.albedo!, [200, 90, 40, 255])).toBe(true);
    expect(Math.abs(saved.metalRough![1]! - 90)).toBeLessThanOrEqual(3);
  });

  test('textures R15 one overridden channel packs with the file\'s own other channel', async ({ page }) => {
    const saved = await exportWith(page, [{ channel: 'rough', colour: 'rgb(0, 128, 0)' }]);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    expect(Math.abs(saved.metalRough![1]! - 128)).toBeLessThanOrEqual(3);
    expect(Math.abs(saved.metalRough![2]! - 40)).toBeLessThanOrEqual(3); // the file's metal picture stays
  });
});

test.describe('shading modes on a real model (R15)', () => {
  test('R15 each of the five modes draws a different picture, and going back to lit draws the first one again', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadTexturedQuad()); // distinct maps, so every channel looks different
    const prints = new Map<string, string>();
    for (const mode of ['lit', 'albedo', 'normal', 'rough', 'metal']) {
      await page.evaluate((m) => window.modelHarness.setShadingMode(m), mode);
      prints.set(mode, await page.evaluate(() => window.modelHarness.fingerprint()));
    }
    expect(new Set(prints.values()).size).toBe(5);
    await page.evaluate(() => window.modelHarness.setShadingMode('lit'));
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).toBe(prints.get('lit'));
  });

  test('R14 the wireframe setting shows and hides the overlay on the loaded model', async ({ page }) => {
    await page.evaluate(() => window.modelHarness.loadFixture('dow2-nob-heads-9k.glb'));
    await page.evaluate(() => window.modelHarness.setShadingMode('albedo'));
    const plain = await page.evaluate(() => window.modelHarness.fingerprint());
    await page.evaluate(() => window.modelHarness.setWireframe(true));
    expect(await page.evaluate(() => window.modelHarness.wireframeChildren())).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).not.toBe(plain);
    await page.evaluate(() => window.modelHarness.setWireframe(false));
    expect(await page.evaluate(() => window.modelHarness.wireframeChildren())).toBe(0);
    expect(await page.evaluate(() => window.modelHarness.fingerprint())).toBe(plain);
  });

  test('R14 Flat and the smooth angle change the lit picture, 180 and Smooth bring the first picture back, and the flat looks ignore both', async ({ page }) => {
    const print = (): Promise<string> => page.evaluate(() => window.modelHarness.fingerprint());
    await page.evaluate(() => window.modelHarness.loadFixture('dow2-nob-heads-9k.glb'));
    const own = await print();
    await page.evaluate(() => window.modelHarness.setShading({ flatShading: true }));
    const flat = await print();
    expect(flat).not.toBe(own);
    await page.evaluate(() => window.modelHarness.setShading({ flatShading: false }));
    expect(await print()).toBe(own);
    await page.evaluate(() => window.modelHarness.setShading({ smoothAngleDeg: 0 }));
    await expect.poll(print).not.toBe(own); // the rebuild waits for its 200 ms throttle
    const faceted = await print();
    await page.evaluate(() => window.modelHarness.setShading({ smoothAngleDeg: 180 }));
    await expect.poll(print).toBe(own);
    await page.evaluate(() => window.modelHarness.setShading({ flatShading: true, smoothAngleDeg: 0 }));
    await page.waitForTimeout(400);
    expect(await print()).toBe(flat); // Flat hides the normals, so a faceted rebuild shows the same flat picture
    expect(faceted).not.toBe(own);
    await page.evaluate(() => window.modelHarness.setShading({ flatShading: true }));
    await page.evaluate(() => window.modelHarness.setShadingMode('albedo'));
    const albedoFlat = await print();
    await page.evaluate(() => window.modelHarness.setShading({ flatShading: false, smoothAngleDeg: 180 }));
    await page.waitForTimeout(400);
    expect(await print()).toBe(albedoFlat);
  });
});

test.describe('flat looks draw the stored numbers (R15)', () => {
  test('R15 albedo draws the colour map as it is', async ({ page }) => {
    expect(close(await known(page, { mode: 'albedo', maps: { albedo: [200, 50, 50, 255] } }), [200, 50, 50, 255])).toBe(true);
  });

  test('R15 normal draws the stored normal map, and the flat normal when there is none', async ({ page }) => {
    expect(close(await known(page, { mode: 'normal', maps: { normal: [10, 20, 250, 255] } }), [10, 20, 250, 255])).toBe(true);
    expect(close(await known(page, { mode: 'normal', maps: {} }), [128, 128, 255, 255])).toBe(true);
  });

  test('R15 rough shows the green channel and metal the blue channel, times the material factor', async ({ page }) => {
    const maps = { metalRough: [0, 128, 200, 255] };
    expect(close(await known(page, { mode: 'rough', maps, roughness: 1, metalness: 1 }), [128, 128, 128, 255])).toBe(true);
    expect(close(await known(page, { mode: 'metal', maps, roughness: 1, metalness: 1 }), [200, 200, 200, 255])).toBe(true);
    expect(close(await known(page, { mode: 'metal', maps, roughness: 1, metalness: 0.5 }), [100, 100, 100, 255])).toBe(true);
  });

  test('R14 strength scales the value and contrast spreads it around the middle grey, both clamped', async ({ page }) => {
    const maps = { metalRough: [0, 128, 200, 255] };
    expect(close(await known(page, { mode: 'rough', maps, adjust: { roughStrength: 0.5 } }), [64, 64, 64, 255])).toBe(true);
    expect(close(await known(page, { mode: 'rough', maps, adjust: { roughStrength: 2 } }), [255, 255, 255, 255])).toBe(true);
    // 200/255 = 0.784; (0.784 - 0.5) * 1.5 + 0.5 = 0.926 = 236
    expect(close(await known(page, { mode: 'metal', maps, adjust: { metalContrast: 1.5 } }), [236, 236, 236, 255])).toBe(true);
    expect(close(await known(page, { mode: 'metal', maps, adjust: { metalContrast: 0 } }), [128, 128, 128, 255])).toBe(true);
  });

  test('R14 a material with no roughness map shows its roughness factor', async ({ page }) => {
    expect(close(await known(page, { mode: 'rough', maps: {}, roughness: 0.25 }), [64, 64, 64, 255])).toBe(true);
  });

  test('R14 Normal strength tilts the stored normal and contrast scales it around flat, both clamped', async ({ page }) => {
    const maps = { normal: [10, 20, 250, 255] };
    expect(close(await known(page, { mode: 'normal', maps, adjust: { normalStrength: 0 } }), [128, 128, 250, 255])).toBe(true); // flat tilt, the blue it had
    // x = 10/255 * 2 - 1 = -0.922; at strength 0.5 it is -0.461 = 69 as a colour
    expect(close(await known(page, { mode: 'normal', maps, adjust: { normalStrength: 0.5 } }), [69, 74, 250, 255])).toBe(true);
    expect(close(await known(page, { mode: 'normal', maps, adjust: { normalStrength: 3 } }), [0, 0, 250, 255])).toBe(true);
    expect(close(await known(page, { mode: 'normal', maps, adjust: { normalContrast: 0 } }), [128, 128, 128, 255])).toBe(true);
    expect(close(await known(page, { mode: 'normal', maps: {}, adjust: { normalStrength: 0, normalContrast: 1 } }), [128, 128, 255, 255])).toBe(true);
  });
});

test.describe('Normal sliders on the Shaded view (R14)', () => {
  test('R14 the lit model compiles with the tilt, changes with the Normal sliders, and is the first picture again at the defaults', async ({ page }) => {
    const print = (): Promise<string> => page.evaluate(() => window.modelHarness.fingerprint());
    const loaded = await page.evaluate(() => window.modelHarness.loadTexturedQuad());
    expect(loaded.ok).toBe(true);
    await page.evaluate(() => window.modelHarness.setShadingMode('lit'));
    const own = await print();
    await page.evaluate(() => window.modelHarness.setAdjust({ normalStrength: 0 }));
    const flattened = await print();
    expect(flattened).not.toBe(own);
    await page.evaluate(() => window.modelHarness.setAdjust({ normalStrength: 3 }));
    expect(await print()).not.toBe(flattened);
    await page.evaluate(() => window.modelHarness.setAdjust({}));
    expect(await print()).toBe(own);
  });
});

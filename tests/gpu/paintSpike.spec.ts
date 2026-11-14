import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window && 'paintSpikeFixture' in window.harness);
});

// Compositing T1: facts the painter design rests on (architecture A2, A4, A6) and the first timings.
test('compositing T1 spike: blending, masks, mips, raw copies, timings', async ({ page }) => {
  const r = await page.evaluate(() => window.harness.paintSpikeFixture());
  console.log(JSON.stringify(r));
  expect(r['albedoMid'], 'A4.1 sRGB target blends in linear light (0.5 over black is 188, not 128)').toBeGreaterThanOrEqual(186);
  expect(r['albedoMid']).toBeLessThanOrEqual(190);
  expect(r['albedoAlpha'], 'B3 destination alpha stays 255').toBe(255);
  expect(r['r8Replace'], 'A4.2 R8 replace blend').toBeGreaterThanOrEqual(152);
  expect(r['r8Replace']).toBeLessThanOrEqual(154);
  expect(r['r8Subtract'], 'A4.2 R8 reverse-subtract blend').toBeGreaterThanOrEqual(76);
  expect(r['r8Subtract']).toBeLessThanOrEqual(78);
  expect(r['colorMaskKept'], 'B4 raw colorMask keeps R and A').toEqual([50, 255]);
  expect(r['colorMaskWritten'], 'B4 raw colorMask writes G and B').toEqual([255, 255]);
  expect(r['afterRestore'], 'B4 after the raw restore the next draw writes every channel').toEqual([0, 0, 0]);
  expect(r['mipCallsWithGenerateOn'], 'B2 three regenerates the mips after every render while generateMipmaps is on').toBe(5);
  expect(r['mipCallsAfterOff'], 'B2 and not at all once it is switched off').toBe(0);
  expect(r['mipLevel3Red'], 'B2 the storage keeps its mip levels after the switch').toBe(255);
  expect(r['halfFloatExtensions']).toEqual([true, true]);
  expect(r['slopeSum'], 'M7 RG16F ONE,ONE accumulation adds').toEqual([127, 255]);
  const copy = r['rawCopy'] as Record<string, number>;
  expect([copy['copyError'], copy['restoreError']], 'M4 raw tile copies raise no GL error').toEqual([0, 0]);
  expect(copy['tileDiffs'], 'M4 restoring a saved tile is byte exact on an sRGB target').toBe(0);
  expect(copy['paintedChanged'], 'the test did change the tile').toBeGreaterThan(0);
  expect(copy['outsideDiffs'], 'nothing outside the tile moved').toBe(0);
  expect(r['copyGlError']).toBe(0);
  expect(r['msFrame64Small'] as number, 'P1b P3 64 stamps of s = 0.12 on three maps at S = 2048').toBeLessThan(4);
  expect(r['msFrame8Large'] as number, 'eight stamps of s = 0.5 on three maps').toBeLessThan(4);
  expect(r['msCopy150Tiles3Targets'] as number, 'P4 150 tiles on 3 targets').toBeLessThan(1.5);
  expect(r['msSwap150Tiles3Targets'] as number, 'P5 swap of 150 tiles on 3 targets').toBeLessThan(3);
  expect(r['msFrame64SmallMips'] as number, 'P6 plus a manual albedo mipmap rebuild').toBeLessThan(4);
  expect(r['glError']).toBe(0);
});

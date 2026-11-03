import { expect, test } from '@playwright/test';

interface Described {
  mimeType: string;
  length: number;
  hash: string;
}
interface Comparison {
  sourceImages: Described[];
  keptImages: Described[];
  reencodedImages: Described[];
  keptMs: number;
  reencodedMs: number;
  keptBytes: number;
  reencodedBytes: number;
  reloadedTextures: string[] | null;
  originalTextures: string[] | null;
}
declare global {
  interface Window {
    exportHarness: {
      fixture: (fileName: string) => Promise<Comparison>;
      texturedQuad: (size: number, mimeType?: 'image/png' | 'image/jpeg', separateMetalRough?: boolean) => Promise<Comparison>;
    };
  }
}

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/ui/exportImages.html');
  await page.waitForFunction(() => window.exportHarness !== undefined);
});

const hashes = (images: Described[]): string[] => images.map((image) => image.hash).sort();

test.describe('mesh edit R25 the file’s pictures are carried over byte for byte', () => {
  test('R25 a model without pictures saves as before', async ({ page }) => {
    const result = await page.evaluate(() => window.exportHarness.fixture('kroot_elder_1model.glb'));
    expect(result.sourceImages).toEqual([]);
    expect(result.keptImages).toEqual([]);
    expect(result.keptBytes).toBe(result.reencodedBytes);
  });

  test('R25 PNG pictures: every one is in the saved file unchanged and the model reloads with the same textures', async ({ page }) => {
    const result = await page.evaluate(() => window.exportHarness.texturedQuad(512, 'image/png'));
    expect(result.sourceImages).toHaveLength(2);
    expect(hashes(result.keptImages)).toEqual(hashes(result.sourceImages));
    expect(result.keptImages.every((image) => image.mimeType === 'image/png')).toBe(true);
    expect(result.reloadedTextures).toEqual(result.originalTextures);
  });

  test('R25 JPEG pictures stay the same JPEG bytes and are not turned into PNG', async ({ page }) => {
    const result = await page.evaluate(() => window.exportHarness.texturedQuad(512, 'image/jpeg'));
    expect(hashes(result.keptImages)).toEqual(hashes(result.sourceImages));
    expect(result.keptImages.every((image) => image.mimeType === 'image/jpeg')).toBe(true);
    expect(result.reencodedImages.every((image) => image.mimeType === 'image/png')).toBe(true); // what the usual export does to them
    expect(result.reloadedTextures).toEqual(result.originalTextures);
  });

  test('R25 large textures: the saved pictures are the source bytes and the export is much faster than encoding them again', async ({ page }) => {
    test.setTimeout(120_000);
    const result = await page.evaluate(() => window.exportHarness.texturedQuad(4096, 'image/png'));
    console.log(`4096 textures: kept ${result.keptMs}ms, re-encoded ${result.reencodedMs}ms`);
    expect(hashes(result.keptImages)).toEqual(hashes(result.sourceImages));
    expect(result.reloadedTextures).toEqual(result.originalTextures);
    expect(result.keptMs).toBeLessThan(result.reencodedMs / 2);
  });

  test('R25 large JPEG textures: kept bytes are far smaller than the PNG the usual export makes', async ({ page }) => {
    test.setTimeout(120_000);
    const result = await page.evaluate(() => window.exportHarness.texturedQuad(4096, 'image/jpeg'));
    console.log(`4096 jpeg textures: kept ${result.keptMs}ms ${result.keptBytes}B, re-encoded ${result.reencodedMs}ms ${result.reencodedBytes}B`);
    expect(hashes(result.keptImages)).toEqual(hashes(result.sourceImages));
    expect(result.keptBytes).toBeLessThan(result.reencodedBytes / 2);
  });

  test('R25 a metalness and a roughness map that differ fall back to the usual export, which still saves a model that loads', async ({ page }) => {
    const result = await page.evaluate(() => window.exportHarness.texturedQuad(256, 'image/png', true));
    expect(result.reloadedTextures).not.toBeNull();
    expect(result.keptImages.length).toBeGreaterThan(0);
    expect(hashes(result.keptImages)).toEqual(hashes(result.reencodedImages)); // the same file as the usual export gives
  });
});

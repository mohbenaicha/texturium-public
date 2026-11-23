import { expect, test } from '@playwright/test';

const MODELS = ['T-skarrik-21k.glb', 'kroot_elder_1model.glb'] as const;
const SIZE = 1024;

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

for (const model of MODELS) {
  const run = (page: import('@playwright/test').Page) => page.evaluate(([name, size]) => window.harness.bakeStartFixture(name as string, 8, size as number), [model, SIZE]);

  test(`R30 hidden ${model}: texels under hidden triangles keep their start byte for byte with fill off and on`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await run(page);
    expect(result.ok).toBe(true);
    expect(result.hiddenTexels).toBeGreaterThan(100);
    expect(result.offHiddenChanged).toBe(0);
    expect(result.onHiddenChanged).toBe(0);
  });

  test(`R18 off ${model}: with fill off a visible texel no view reaches keeps its start pixel (never black)`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await run(page);
    expect(result.ok).toBe(true);
    expect(result.visibleUnreached).toBeGreaterThan(0);
    expect(result.offUnreachedChanged! / result.visibleUnreached!).toBeLessThan(0.01); // a texel whose centre sits on a triangle edge may be drawn by neither triangle: the GPU edge rule makes it gutter
  });

  test(`R18 on ${model}: with fill on the unreached visible texels take the surface fill, overwriting the start`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await run(page);
    expect(result.ok).toBe(true);
    expect(result.onUnreachedChanged).toBeGreaterThan(0);
  });

  test(`R56 ${model}: texels the views reach equal the blend of a bake with no start, and no start means opaque black under unreached texels`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await run(page);
    expect(result.ok).toBe(true);
    expect(result.offReachedEqualsBlank).toBe(0);
    expect(result.blankUnreachedNotBlack! / result.visibleUnreached!).toBeLessThan(0.01); // same edge texels as above
  });

  test(`R56 ${model}: the same inputs give the same bytes and the ledger returns to its steady entries`, async ({ page }) => {
    test.setTimeout(240_000);
    const result = await run(page);
    expect(result.ok).toBe(true);
    expect(result.hashOffFirst).toBe(result.hashOffSecond);
    expect(result.ledgerAfter).toEqual(result.ledgerBefore);
  });
}

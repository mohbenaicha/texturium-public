import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R9 the atlas PNG of T is square at the requested size with one crop rect per camera', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.ok).toBe(true);
  expect(summary.pngWidth).toBe(2048);
  expect(summary.pngHeight).toBe(2048);
  expect(summary.cameraCount).toBe(6 + (summary.auxCount ?? 0) - (summary.droppedAuxCount ?? 0));
  expect(summary.cropRectsInsideAtlas).toBe(true);
});

test('TestR50_fill_views_that_did_not_fit_leave_the_cameras_the_square_sides_and_the_atlas_ids_and_are_listed_as_dropped', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFillFixture('kroot_elder_1model.glb', 1024));
  expect(summary.ok).toBe(true);
  const dropped = summary.droppedAuxIds ?? [];
  const selected = summary.selectedAuxIds ?? [];
  expect(dropped.length).toBeGreaterThan(0); // at 1K not every fill view of the elder fits
  expect(dropped.length).toBeLessThan(selected.length);
  expect(dropped.every((id) => selected.indexOf(id) >= (summary.requiredAuxCount ?? 0))).toBe(true); // only fill views were dropped
  const kept = ['core-0', 'core-1', 'core-2', 'core-3', 'core-4', 'core-5', ...selected.filter((id) => !dropped.includes(id))];
  expect(summary.atlasCameraIds).toEqual(kept);
  expect(summary.capturedCameraIds).toEqual(kept);
  expect(summary.atlasSquareCount).toBe(kept.length);
});

test('R49 the returned layout puts the model in every tile and leaves tile gaps untouched', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.tileModelFractions?.filter((fraction) => fraction <= 0.02)).toEqual([]);
  expect(summary.nonBackgroundOutsideTiles).toBe(0);
  // Every core square ends no smaller than its weight square less its tolerance (Front/Back/Top 10%, Right/Left/Bottom 15%).
  const tolerance = [0.1, 0.15, 0.1, 0.15, 0.1, 0.15];
  summary.coreScaleRatios?.forEach((ratio, layer) => expect(ratio).toBeGreaterThanOrEqual(1 - (tolerance[layer] ?? 0) - 0.005));
  expect(summary.coreScaleRatios).toHaveLength(6);
});

test('R4 the trim never cuts the silhouette: no model pixel on the outer ring of any tile', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.tileEdgeModelPixels).toBe(0);
});

test('R49 the layout is trimmed, or the untrimmed fallback with every core square at its weight', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(['trimmed', 'square']).toContain(summary.layout);
  if (summary.layout === 'square') summary.coreScaleRatios?.forEach((ratio) => expect(ratio).toBe(1));
});

for (const fileName of ['T-skarrik-21k.glb', 'kroot_elder_1model.glb']) {
  test(`R49 on ${fileName} every core tile equals the crop of the full square render and the square holds nothing outside the tile`, async ({ page }) => {
    test.setTimeout(240_000);
    const summary = await page.evaluate((name) => window.harness.subWindowFixture(name), fileName);
    expect(summary.ok).toBe(true);
    expect(summary.tiles).toHaveLength(6);
    for (const tile of summary.tiles ?? []) {
      expect(tile.cropWidthPx).toBe(tile.tileWidth);
      expect(tile.cropHeightPx).toBe(tile.tileHeight);
      expect(tile.mismatchPct).toBeLessThan(0.5);
      expect(tile.modelPixelsOutsideTile).toBe(0);
    }
  });
}

test('R10 snapshots are untextured grey on a uniform opaque background', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048));
  expect(summary.nonGreyPixels).toBe(0);
  expect(summary.backgroundPixel).toEqual([0x30, 0x30, 0x30, 255]);
  expect(summary.minAlpha).toBe(255);
});

test('R9 a 1K atlas also works and cameras keep their order: core 0-5 then aux', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 1024));
  expect(summary.ok).toBe(true);
  expect(summary.pngWidth).toBe(1024);
  expect(summary.cameraIdsInOrder).toBe(true);
});

test('R15 captureAtlas returns aborted when cancelled', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.captureFixture('T-skarrik-21k.glb', 2048, true));
  expect(summary.ok).toBe(false);
  expect(summary.errorCode).toBe('aborted');
});

test('R10 with a snapshot look the tiles show the given scene on the same layout, enter and leave run once, also when cancelled', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.snapshotLookFixture('T-skarrik-21k.glb', 1024));
  expect(summary.ok).toBe(true);
  expect(summary.redPixelsGrey).toBe(0);
  expect(summary.redPixels).toBeGreaterThan(50_000);
  expect(summary.backgroundPixel).toEqual([0x30, 0x30, 0x30, 255]);
  expect(summary.sameLayout).toBe(true);
  expect(summary.events).toEqual(['enter', 'leave']);
  expect(summary.abortedCode).toBe('aborted');
  expect(summary.abortedEvents).toEqual(['enter', 'leave']);
});

test('R10 with the wireframe the grey tiles carry dark lines on the same layout, still grey, and a look ignores the wireframe', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.snapshotLookFixture('T-skarrik-21k.glb', 1024));
  expect(summary.ok).toBe(true);
  expect(summary.darkPixelsGrey).toBe(0);
  expect(summary.darkPixelsWireframe).toBeGreaterThan(2000);
  expect(summary.wireframeSameLayout).toBe(true);
  expect(summary.wireframeNonGreyPixels).toBe(0);
  expect(summary.wireframeIgnoredWithLook).toBe(true);
});

test('R10 with the tile border every tile gets a white edge outside it, nothing else changes, and the layout is the same for the grey, wireframe and look renders', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.snapshotLookFixture('T-skarrik-21k.glb', 1024));
  expect(summary.ok).toBe(true);
  for (const stats of [summary.borderGrey, summary.borderWireframe, summary.borderViewport]) {
    expect(stats).toBeDefined();
    expect(stats!.changedPixels).toBeGreaterThan(500);
    expect(stats!.changedInsideTiles).toBe(0);
    expect(stats!.changedFarFromTiles).toBe(0);
    expect(stats!.whiteMidEdges).toBe(stats!.expectedMidEdges);
    expect(stats!.sameLayout).toBe(true);
  }
});

test('R10 with depth every tile is a grey depth map using the full range on the same layout, the wireframe adds lines, and a look ignores both', async ({ page }) => {
  const summary = await page.evaluate(() => window.harness.snapshotLookFixture('T-skarrik-21k.glb', 1024));
  expect(summary.ok).toBe(true);
  expect(summary.depthNonGreyPixels).toBe(0);
  expect(summary.depthDarkest).toBeLessThan(40);
  expect(summary.depthBrightest).toBeGreaterThan(215);
  expect(summary.depthSameLayout).toBe(true);
  expect(summary.depthWireframeDifferentPixels).toBeGreaterThan(2000);
  expect(summary.depthIgnoredWithLook).toBe(true);
});

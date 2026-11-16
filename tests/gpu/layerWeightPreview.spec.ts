import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('engine R54 the layer weight preview is a square grey picture of the layer share that follows its value and leaves the live state alone', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.layerWeightPreviewFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.width).toBe(64);
  expect(result.height).toBe(64);
  expect(result.greyOnly).toBe(true);
  expect(result.cornerBlack).toBe(true);
  expect(result.maxGrey).toBeGreaterThan(0);
  expect(result.meanHigh).toBeGreaterThan(result.meanLow);
  expect(result.otherLayerDiffers).toBe(true);
  expect(result.materialValuesUnchanged).toBe(true);
  expect(result.snapshotUnchanged).toBe(true);
  expect(result.memoryUnchangedMiB).toBe(true);
});

test('engine R54 weightRevision rises with a drag, undo, redo and reset and not with an active flag, the debug view or a preview', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.layerWeightPreviewFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.revisionAfterActive).toBe(result.revisionStart);
  expect(result.revisionAfterDrag).toBeGreaterThan(result.revisionAfterActive);
  expect(result.revisionAfterUndo).toBeGreaterThan(result.revisionAfterPreview);
  expect(result.revisionAfterRedo).toBeGreaterThan(result.revisionAfterUndo);
  expect(result.revisionAfterReset).toBeGreaterThan(result.revisionAfterRedo);
  expect(result.revisionAfterDebug).toBe(result.revisionAfterReset);
});

test('engine R54 an unknown layer, a bad size and a disposed session give an error result', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.layerWeightPreviewFixture());
  expect(result.badLayerCode).toBe('internal');
  expect(result.badSizeCode).toBe('internal');
  expect(result.afterDisposeCode).toBe('aborted');
});

import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

// Custom R21-R24: three images (two core, one aux), core camera 5 on no image.
test('custom R21 R22 R24 a set of several images opens one bitmap at a time, keeps the unassigned layer disabled through a rebuild, and ignores its slot in the image', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.multiImageSessionFixture());
  expect(result.errorCode).toBeUndefined();

  // R21: every image is opened and closed in turn, image 0, 1 then the aux image 2
  expect(result.opensDuringEntry).toEqual([0, 1, 2]);
  expect(result.peakOpenBitmaps).toBe(1);
  expect(result.openBitmapsAfterEntry).toBe(0);

  // R22: the layer without an image is disabled; calls on it are refused, and a rebuild keeps it so
  expect(result.enabledLayers).toEqual([true, true, true, true, true, false]);
  expect(result.disabledActivateCode).toBe('internal');
  expect(result.disabledResetCode).toBe('internal');
  expect(result.disabledCoverageCode).toBe('internal');
  expect(result.enabledAfterRebuild).toEqual([true, true, true, true, true, false]);
  expect(result.peakOpenBitmapsWithRebuild).toBe(1);
  expect(result.bakeAfterRebuild).toBe(result.bakeBeforeRebuild);

  // R22: the debug projection works, and a stroke over the enabled layers is undone to the same bake
  expect(result.debugProjectionOk).toBe(true);
  expect(result.bakeAfterUndo).toBe(result.bakeBeforeRebuild);

  // R24: dispose() during a rebuild cancels it: aborted, at most the image being read is opened, none stays open, and the slot is free (the next session opens)
  expect(result.disposeDuringRebuildCode).toBe('aborted');
  expect(result.opensAfterDispose).toBeLessThanOrEqual(1);
  expect(result.openBitmapsAfterDispose).toBe(0);

  // R24: the ledger reports the resident set after entry, the same after a rebuild, and nothing after dispose
  expect(result.steadyMiB).toBeGreaterThan(0);
  expect(result.afterRebuildMiB).toBeCloseTo(result.steadyMiB, 3);
  expect(result.afterDisposeMiB).toBe(0);

  // R22: what the image holds in the disabled camera's slot changes nothing
  expect(result.bakeWithMagentaInDisabledSlot).toBe(result.bakeBeforeRebuild);
});

test('custom R21 each camera\'s tile comes from its own image: the layers hold the colour of their image, and the slot of the camera with no image holds nothing', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.multiImageSessionFixture());
  expect(result.errorCode).toBeUndefined();
  // image 0 is painted with the palette colour of cameras 0-2, image 1 with that of cameras 3-4; the colours differ per camera
  const PALETTE = [[220, 60, 60], [60, 200, 70], [60, 80, 220], [230, 210, 50], [200, 70, 200]];
  expect(result.layerColours).toHaveLength(6);
  PALETTE.forEach((colour, layer) => {
    const read = result.layerColours[layer];
    expect(read, `layer ${layer} holds a tile`).not.toBeNull();
    read!.forEach((value, channel) => expect(Math.abs(value - colour[channel]!), `layer ${layer} channel ${channel}`).toBeLessThanOrEqual(2));
  });
  expect(result.layerColours[5]).toBeNull();
  expect(result.disabledLayerAllZero).toBe(true);
});

test('custom R22 a real context loss and restore keeps the camera with no image disabled, and the rebuild gives the same bake', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.multiImageSessionFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.phaseDuringContextLoss).toBe('rebuilding');
  expect(result.editCodeDuringContextLoss).toBe('context-lost'); // every edit is refused until the rebuild
  expect(result.enabledAfterContextLoss).toEqual([true, true, true, true, true, false]);
  expect(result.disabledActivateCodeAfterContextLoss).toBe('internal');
  expect(result.bakeAfterContextLoss).toBe(result.bakeBeforeRebuild);
  expect(result.peakOpenBitmapsWithContextLoss).toBe(1); // the images are decoded again one at a time
  expect(result.openBitmapsAfterContextLoss).toBe(0);
});

test('custom R21 an image that cannot be opened gives image-unreadable naming the image', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.multiImageSessionFixture());
  expect(result.unreadableImageCode).toBe('image-unreadable');
  expect(result.unreadableImageMessage).toContain('image 2');
});

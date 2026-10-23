import { expect, test } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R34 only one session at a time: a second createSession is refused with session-active until the first is disposed', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.sessionLifecycleFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.firstOk).toBe(true);
  expect(result.secondCode).toBe('session-active');
  expect(result.thirdOk).toBe(true);
});

// R35 has no fixed cap: the ledger reports the resident memory and the snapshot carries it.
test('R35 resident memory of a session at a 2K atlas is reported by the snapshot', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.sessionLifecycleFixture());
  expect(result.phaseWhileLive).toBe('ready');
  expect(result.steadyMemoryMiB).toBeGreaterThan(20);
});

test('R34 dispose is idempotent and calls after it return aborted', async ({ page }) => {
  test.setTimeout(180_000);
  const result = await page.evaluate(() => window.harness.sessionLifecycleFixture());
  expect(result.doubleDisposeOk).toBe(true);
  expect(result.afterDisposeCode).toBe('aborted');
  expect(result.phaseAfterDispose).toBe('disposed');
  expect(result.memoryAfterDisposeMiB).toBe(0);
});

for (const fileName of ['T-skarrik-21k.glb', 'dow2-nob-heads-9k.glb', 'kroot_elder_1model.glb']) {
  test(`R35 steady memory of a session on ${fileName} at a 2K atlas is reported by the ledger`, async ({ page }) => {
    test.setTimeout(300_000);
    const result = await page.evaluate((name) => window.harness.sessionMemoryFixture(name), fileName);
    expect(result.errorCode).toBeUndefined();
    expect(result.phase).toBe('ready');
    expect(result.steadyMiB).toBeGreaterThan(20);
  });
}

test('R36 after a bake and after the debug projection the memory returns to the steady total, and the debug view has its own material', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionEditFixture());
  expect(result.afterBakeMiB).toBeCloseTo(result.steadyMiB, 3);
  expect(result.debugOnFlag).toBe(true);
  expect(result.debugMaterialIsOwn).toBe(true);
  expect(result.debugOnMiB).toBeGreaterThan(result.steadyMiB);
  expect(result.afterDebugFlag).toBe(false);
  expect(result.afterDebugMiB).toBeCloseTo(result.steadyMiB, 3);
});

test('R24 the brush scratch exists only during a stroke: memory drops back when the stroke ends, also for a lone stamp', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionEditFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.inStrokeMiB).toBeGreaterThan(result.steadyMiB + 5);
  expect(result.afterStrokeMiB).toBeCloseTo(result.steadyMiB, 3);
  expect(result.afterImplicitStampMiB).toBeCloseTo(result.steadyMiB, 3);
});

test('R29 undo and redo through the session change the snapshot flags and the bake, and a lone stamp is one undo entry', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionEditFixture());
  expect(result.canUndoAfterStroke).toBe(true);
  expect(result.canUndoAfterImplicit).toBe(true);
  expect(result.hashPainted).not.toBe(result.hashDefault);
  expect(result.afterUndo).toEqual({ canUndo: false, canRedo: true });
  expect(result.hashUndone).toBe(result.hashDefault);
  expect(result.afterRedo).toEqual({ canUndo: true, canRedo: false });
  expect(result.hashRedone).toBe(result.hashPainted);
});

test('R27 resetLayer and resetAll return the values to 0.5 and the brush to 1, and the bake is the default bake again', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionEditFixture());
  expect(result.valuesAfterDrag.every((value) => value > 0.5)).toBe(true);
  expect(result.valuesAfterReset[0]).toBe(0.5);
  expect(result.valuesAfterReset.slice(1).every((value) => value > 0.5)).toBe(true);
  expect(result.hashAfterResetAll).toBe(result.hashDefault);
});

test('R38 after context loss and rebuild the bake is identical, edits not yet exported survive, and undo still works', async ({ page }) => {
  test.setTimeout(300_000);
  const result = await page.evaluate(() => window.harness.sessionContextLossFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.hashSecondEdit).not.toBe(result.hashFirstEdit);
  expect(result.phaseDuringLoss).toBe('rebuilding');
  expect(result.editCodeDuringLoss).toBe('context-lost');
  expect(result.bakeCodeDuringLoss).toBe('context-lost');
  expect(result.rebuildOk).toBe(true);
  expect(result.phaseAfterRebuild).toBe('ready');
  expect(result.hashAfterRebuild).toBe(result.hashSecondEdit);
  expect(result.canUndoAfterRebuild).toBe(true);
  expect(result.hashAfterUndo).toBe(result.hashFirstEdit);
  expect(result.valuesAfterRebuild[0]).toBeCloseTo(0.3, 4);
});

test('R38 two rebuild() calls at once both succeed and leave one consistent set', async ({ page }) => {
  test.setTimeout(300_000);
  const result = await page.evaluate(() => window.harness.sessionContextLossFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.rebuildOk).toBe(true);
  expect(result.secondRebuildOk).toBe(true);
  expect(result.hashAfterRebuild).toBe(result.hashSecondEdit);
});

test('R27 and R29 one undo after resetAll or resetLayer brings back the values and the painted brush', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionResetUndoFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.valuesEdited.some((value) => value !== 0.5)).toBe(true);
  expect(result.valuesAfterResetAllUndo).toEqual(result.valuesEdited);
  expect(result.hashAfterResetAllUndo).toBe(result.hashEdited);
  expect(result.canRedoAfterResetAllUndo).toBe(true);
  expect(result.valuesAfterResetLayerUndo).toEqual(result.valuesEdited);
  expect(result.hashAfterResetLayerUndo).toBe(result.hashEdited);
});

test('R34 every call after dispose returns aborted, even with a bad argument; a bake is in phase baking while it runs; dispose during a bake ends it with aborted', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionRobustnessFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.resetLayerAfterDisposeCode).toBe('aborted');
  expect(result.phaseDuringBake).toBe('baking');
  expect(result.phaseAfterBake).toBe('ready');
  expect(result.disposeDuringBakeOk).toBe(false);
  expect(result.disposeDuringBakeCode).toBe('aborted');
});

test('R24 a stamp that fails halfway still releases its scratch buffer and the next stamp works', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionRobustnessFixture());
  expect(result.failedStampCode).toBe('internal');
  expect(result.afterFailedStampMiB).toBeCloseTo(result.steadyMiB, 3);
  expect(result.stampAfterFailureOk).toBe(true);
});

test('R29 a stroke whose stamp or end fails is rolled back: same bake, same layer values, no changed tile, no undo entry', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionStrokeRollbackFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.hashBase).not.toBe(result.hashFresh);
  expect(result.valuesMidStroke).not.toEqual(result.valuesBase);
  expect(result.failedStampCode).toBe('internal');
  expect(result.hashAfterFailedStamp).toBe(result.hashBase);
  expect(result.valuesAfterFailedStamp).toEqual(result.valuesBase);
  expect(result.changedTilesAfterFailedStamp).toBe(0);
  expect(result.failedEndCode).toBe('internal');
  expect(result.hashAfterFailedEnd).toBe(result.hashBase);
  expect(result.valuesAfterFailedEnd).toEqual(result.valuesBase);
  expect(result.changedTilesAfterFailedEnd).toBe(0);
  expect(result.failedLateEndCode).toBe('internal');
  expect(result.hashAfterFailedLateEnd).toBe(result.hashBase);
  expect(result.valuesAfterFailedLateEnd).toEqual(result.valuesBase);
  expect(result.changedTilesAfterFailedLateEnd).toBe(0);
  expect(result.failedRestoreCode).toBe('internal');
  expect(result.phaseAfterFailedRestore).toBe('rebuilding');
  expect(result.errorCodesAfterFailedRestore).toEqual(['internal']);
  expect(result.rebuildOk).toBe(true);
  expect(result.hashAfterRebuild).toBe(result.hashBase);
  expect(result.valuesAfterRebuild).toEqual(result.valuesBase);
  expect(result.changedTilesAfterRebuild).toBe(0);
  expect(result.hashAfterUndo).toBe(result.hashFresh);
  expect(result.canUndoAfterUndo).toBe(false);
});

test('R38 the same holds on the T model: context loss and rebuild give the same bake hash and undo still works', async ({ page }) => {
  test.setTimeout(400_000);
  const result = await page.evaluate(() => window.harness.sessionContextLossFixture('T-skarrik-21k.glb'));
  expect(result.errorCode).toBeUndefined();
  expect(result.hashSecondEdit).not.toBe(result.hashFirstEdit);
  expect(result.rebuildOk).toBe(true);
  expect(result.hashAfterRebuild).toBe(result.hashSecondEdit);
  expect(result.hashAfterUndo).toBe(result.hashFirstEdit);
});

test('R38 exportState lists tiles that went back to neutral, lists nothing twice, and a session built from the export bakes the same', async ({ page }) => {
  test.setTimeout(300_000);
  const result = await page.evaluate(() => window.harness.sessionExportFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.firstTileCount).toBeGreaterThan(0);
  expect(result.firstAllNeutral).toBe(false);
  expect(result.secondTileCount).toBe(0);
  expect(result.afterUndoTileCount).toBe(result.firstTileCount);
  expect(result.afterUndoAllNeutral).toBe(true);
  expect(result.afterUndoAgainCount).toBe(0);
  expect(result.hashAfterReload).toBe(result.hashBeforeReload);
  expect(result.seededExportCount).toBe(0);
  expect(result.afterResetTileCount).toBe(result.firstTileCount);
  expect(result.afterResetAllNeutral).toBe(true);
  expect(result.valuesRoundTrip[0]).toBeCloseTo(0.75, 4);
});

test('R38 a stored brush tile that does not fit the map is refused with an error, not ignored', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionExportFixture());
  expect(result.invalidTileCode).toBe('internal');
});

for (const fileName of ['T-skarrik-21k.glb', 'kroot_elder_1model.glb']) {
  test(`R21 on ${fileName} a new session has every layer at 0.5, and its bake equals the bake with the neutral values given explicitly`, async ({ page }) => {
    test.setTimeout(300_000);
    const result = await page.evaluate((name) => window.harness.sessionPresetFixture(name), fileName);
    expect(result.errorCode).toBeUndefined();
    expect(result.defaultValues).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(result.hashExplicitNeutral).toBe(result.hashDefault);
  });

  test(`R22 on ${fileName} a session built with the Hunyuan preset shows v = multiplier / 2 and bakes differently from the neutral values`, async ({ page }) => {
    test.setTimeout(300_000);
    const result = await page.evaluate((name) => window.harness.sessionPresetFixture(name), fileName);
    expect(result.errorCode).toBeUndefined();
    expect(result.presetValues).toEqual([0.5, 0.05, 0.25, 0.05, 0.025, 0.025]);
    expect(result.hashPreset).not.toBe(result.hashDefault);
    expect(result.hashPresetAgain).toBe(result.hashPreset);
  });
}

test('R43 the overlap table is measured once and R33 the coverage mask once per size, and creating a session decodes no image again', async ({ page }) => {
  test.setTimeout(240_000);
  const result = await page.evaluate(() => window.harness.sessionCacheFixture());
  expect(result.errorCode).toBeUndefined();
  expect(result.bitmapDecodesDuringCreate).toBe(0);
  expect(result.firstMaskDrawCalls).toBeGreaterThan(0);
  expect(result.secondMaskDrawCalls).toBe(0);
  expect(result.equalizeDrawCalls).toBe(0);
  expect(result.maskSize).toEqual([512, 512]);
  expect(result.masksAreDistinctCopies).toBe(true);
  expect(result.masksClosedIndependently).toBe(true);
});

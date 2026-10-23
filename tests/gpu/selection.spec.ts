import { expect, test } from '@playwright/test';

const goal98 = { stopRule: 'goal', goalPct: 98, maxAux: 30, extraCandidates: false } as const;

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test('R6 T: six core views cover 90.12% of the surface area and 8 aux views reach 98.07% (PoC table)', async ({ page }) => {
  const summary = await page.evaluate((options) => window.harness.selectFixture('T-skarrik-21k.glb', options), goal98);
  expect(summary.ok).toBe(true);
  expect(summary.baseCoveragePct).toBeCloseTo(90.12, 0);
  expect(Math.abs((summary.baseCoveragePct ?? 0) - 90.12)).toBeLessThan(0.5);
  expect(summary.auxCount).toBe(8);
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 98.07)).toBeLessThan(0.5);
  expect(summary.stopReason).toBe('goal');
});

test('R6 T: the coverage curve is monotonic with a positive gain at every step', async ({ page }) => {
  const summary = await page.evaluate((options) => window.harness.selectFixture('T-skarrik-21k.glb', options), goal98);
  const curve = summary.curve ?? [];
  expect(curve.length).toBeGreaterThan(2);
  for (let i = 1; i < curve.length; i += 1) {
    expect(curve[i]!.coveragePct).toBeGreaterThan(curve[i - 1]!.coveragePct);
    expect(curve[i]!.gainPct).toBeGreaterThan(0);
  }
});

// The PoC table (71.66% / 77.57%) counted K's 4 zero-area triangles as 0.5 area each, which inflated the surface total
// (8.88 -> 10.88). With zero area they add nothing, so the same coverage reads 71.66 * 10.88 / 8.88 = 87.81% and 95.05% (approved 2026-10-18).
test('R6 K: six core views cover 87.81% and the 24 ring views together reach 95.05% (PoC table corrected for zero-area triangles)', async ({ page }) => {
  const options = { stopRule: 'goal', goalPct: 98, maxAux: 30, extraCandidates: false } as const;
  const summary = await page.evaluate((o) => window.harness.selectFixture('kroot_elder_1model.glb', o), options);
  expect(Math.abs((summary.baseCoveragePct ?? 0) - 87.81)).toBeLessThan(0.5);
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 95.05)).toBeLessThan(0.5);
  expect(['exhausted', 'no-gain']).toContain(summary.stopReason);
});

test('R7 count rule on T gives exactly 4 aux views at 96.88%', async ({ page }) => {
  const options = { stopRule: 'count', count: 4, maxAux: 30, extraCandidates: false } as const;
  const summary = await page.evaluate((o) => window.harness.selectFixture('T-skarrik-21k.glb', o), options);
  expect(summary.auxCount).toBe(4);
  expect(summary.stopReason).toBe('count');
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 96.88)).toBeLessThan(0.5);
});

test('R7 Hunyuan rule on K at the default 0.5% minimum gain requires 4 aux views and reaches about 92.4%', async ({ page }) => {
  const options = { stopRule: 'hunyuan', minGainPct: 0.5, maxAux: 30, extraCandidates: false } as const;
  const summary = await page.evaluate((o) => window.harness.selectFixture('kroot_elder_1model.glb', o), options);
  expect(summary.stopReason).toBe('min-gain');
  expect(summary.auxCount).toBe(4);
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 92.36)).toBeLessThan(0.5);
});

test('R7 Hunyuan rule on K with a 1% minimum gain stops after 2 to 3 aux views because the next gain is 1% or less', async ({ page }) => {
  const options = { stopRule: 'hunyuan', minGainPct: 1, maxAux: 30, extraCandidates: false } as const;
  const summary = await page.evaluate((o) => window.harness.selectFixture('kroot_elder_1model.glb', o), options);
  expect(summary.stopReason).toBe('min-gain');
  expect(summary.auxCount).toBeGreaterThanOrEqual(2);
  expect(summary.auxCount).toBeLessThanOrEqual(3);
});

test('R7 extra candidates reach 98.10% on T with 7 aux views (PoC table)', async ({ page }) => {
  const options = { stopRule: 'goal', goalPct: 98, maxAux: 30, extraCandidates: true } as const;
  const summary = await page.evaluate((o) => window.harness.selectFixture('T-skarrik-21k.glb', o), options);
  expect(summary.candidateCount).toBe(66);
  expect(summary.auxCount).toBe(7);
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 98.1)).toBeLessThan(0.5);
});

test('R6 D (8 heads): selection runs, coverage never decreases and the stop reason is recorded', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.selectFixture('dow2-nob-heads-9k.glb', o), goal98);
  expect(summary.ok).toBe(true);
  expect(summary.finalCoveragePct ?? 0).toBeGreaterThanOrEqual(summary.baseCoveragePct ?? 100);
  expect(summary.stopReason).toBeTruthy();
});

test('R6 D (8 heads): the goal rule gives 5 aux views at 98.3% by area (PoC, within 0.5 point)', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.selectFixture('dow2-nob-heads-9k.glb', o), goal98);
  expect(summary.ok).toBe(true);
  expect(summary.auxCount).toBe(5);
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 98.3)).toBeLessThan(0.5);
});

test('R4 core frustums fitted to the silhouette are unclipped and fill at least 90% of the frame', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.selectFixture('T-skarrik-21k.glb', o), goal98);
  const fits = summary.coreFits ?? [];
  expect(fits).toHaveLength(6);
  for (const fit of fits) {
    expect(fit.clipped).toBe(false);
    expect(fit.fill).toBeGreaterThan(0.9);
  }
});

test('R8 chooseCameras returns six core cameras with layers 0-5, then aux cameras with no layer', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o), goal98);
  expect(summary.ok).toBe(true);
  const cameras = summary.cameras ?? [];
  expect(cameras.slice(0, 6).map((c) => [c.role, c.layerIndex])).toEqual([0, 1, 2, 3, 4, 5].map((i) => ['core', i]));
  expect(cameras.slice(6).every((c) => c.role === 'aux' && c.layerIndex === undefined)).toBe(true);
  expect(cameras.length - 6).toBe(summary.auxCameraIds?.length);
  expect(new Set(cameras.map((c) => c.id)).size).toBe(cameras.length);
  expect(summary.auxCameraIds).toEqual(cameras.slice(6).map((c) => c.id));
});

test('TestR50_chooseCameras_returns_the_required_views_then_the_fill_views_and_the_count_that_splits_them', async ({ page }) => {
  const hunyuan = { stopRule: 'hunyuan', minGainPct: 0.5, maxAux: 30, extraCandidates: false } as const;
  const summary = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o), hunyuan);
  expect(summary.ok).toBe(true);
  const cameras = summary.cameras ?? [];
  expect(summary.requiredAuxCount).toBe(4);
  expect(summary.auxCameraIds?.length).toBeGreaterThan(4); // fill views follow the required ones
  expect(summary.auxCameraIds).toEqual(cameras.slice(6).map((c) => c.id));
  expect(summary.stopReason).toBe('min-gain');
  expect(Math.abs((summary.finalCoveragePct ?? 0) - 92.36)).toBeLessThan(0.5); // describes the 4 required views only
  const counted = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o), { stopRule: 'count', count: 4, maxAux: 30, extraCandidates: false } as const);
  expect(counted.requiredAuxCount).toBe(4);
  expect(counted.auxCameraIds).toEqual(summary.auxCameraIds?.slice(0, 4)); // the required views are the first picks
  const goal = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o), goal98);
  expect(goal.requiredAuxCount).toBe(goal.auxCameraIds?.length); // the goal rule has no fill views
});

test('R4 chooseCameras fits every returned frustum to the silhouette, symmetric and square', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o), goal98);
  for (const camera of summary.cameras ?? []) {
    expect(camera.frustumSymmetric).toBe(true);
    expect(camera.half).toBeLessThan(camera.initialHalf);
  }
});

const hunyuanDefault = { stopRule: 'hunyuan', minGainPct: 0.5, maxAux: 30, extraCandidates: false } as const;

for (const fileName of ['kroot_elder_1model.glb', 'T-skarrik-21k.glb']) {
  test(`R7a ${fileName}: every core and aux camera ends with a square frustum of the silhouette's larger extent x 1.04`, async ({ page }) => {
    const summary = await page.evaluate((o) => window.harness.silhouetteFitFixture(o.fileName, o.options), { fileName, options: hunyuanDefault });
    expect(summary.ok).toBe(true);
    const cameras = summary.cameras ?? [];
    expect(cameras.filter((c) => c.role === 'core')).toHaveLength(6);
    expect(cameras.filter((c) => c.role === 'aux').length).toBeGreaterThan(0);
    for (const camera of cameras) {
      expect(camera.squareFrustum, camera.id).toBe(true);
      // The fit reads the silhouette from a 1536 px id render, so it may differ from the exact vertex extent by about a pixel each side.
      expect(Math.abs(camera.half - camera.expectedHalf), camera.id).toBeLessThan(2 * camera.pixelWorld);
      expect(camera.centerOffset, camera.id).toBeLessThan(2 * camera.pixelWorld);
    }
  });
}

test('R7a the chosen aux cameras are the same views that selection on the unfitted frusta picks, in the same order', async ({ page }) => {
  for (const [fileName, options] of [['kroot_elder_1model.glb', hunyuanDefault], ['T-skarrik-21k.glb', goal98]] as const) {
    const summary = await page.evaluate((o) => window.harness.silhouetteFitFixture(o.fileName, o.options), { fileName, options });
    expect(summary.ok).toBe(true);
    const fitted = summary.fittedPicks ?? [];
    const unfitted = summary.unfittedPicks ?? [];
    expect(unfitted.length).toBeGreaterThan(0);
    expect(fitted.map((c) => c.id)).toEqual(unfitted.map((_, i) => `aux-${i}`));
    expect(fitted.map(({ name, azimuthDeg, elevationDeg }) => ({ name, azimuthDeg, elevationDeg }))).toEqual(unfitted);
  }
});

test('R7 chooseCameras records the stop reason, coverage, candidate count and diagnostics', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o), goal98);
  expect(summary.candidateCount).toBe(30);
  expect(summary.idRenderSizePx).toBe(1536);
  expect(summary.stopReason).toBeTruthy();
  expect(summary.finalCoveragePct ?? 0).toBeGreaterThanOrEqual(summary.baseCoveragePct ?? 100);
  const d = summary.diagnostics;
  expect(d?.allCandidatesPct ?? 0).toBeGreaterThanOrEqual(summary.finalCoveragePct ?? 100);
  expect(d?.allAnyAnglePct ?? 0).toBeGreaterThanOrEqual(d?.allCandidatesPct ?? 100);
  expect(d?.allAnyAnglePct ?? 0).toBeGreaterThanOrEqual(d?.baseAnyAnglePct ?? 100);
});

test('R15 chooseCameras returns aborted when cancelled', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.chooseCamerasFixture('kroot_elder_1model.glb', o, true), goal98);
  expect(summary.ok).toBe(false);
  expect(summary.errorCode).toBe('aborted');
});

test('R15 aborting the triangle-id renders returns aborted', async ({ page }) => {
  const summary = await page.evaluate((o) => window.harness.selectFixture('T-skarrik-21k.glb', o, true), goal98);
  expect(summary.ok).toBe(false);
  expect(summary.errorCode).toBe('aborted');
});

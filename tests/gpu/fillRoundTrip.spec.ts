import { expect, test } from '@playwright/test';

// R49 read-back of a layout with mixed aux tile sizes (the aux fill proof). The same cameras are laid out by the fill pass and as
// full-square tiles on a grid; a position-sensitive pattern goes through the real buildCoreResources and accumulateAuxBase and the
// two aux bases must agree. Two negative controls (every aux crop rect read 10 px off, the trim ignored) must break the same comparison,
// otherwise the comparison could not tell a wrong read from a right one. Thresholds were set before the first run:
// coverage mismatch <= 0.5% of the union, >= 99% of the shared texels within 3 sRGB bytes, p99 alpha difference <= 2%.
const ATLAS_PX = 2048;
const REQUIRED_GAIN_PCT = 0.5;
const MAX_COVERAGE_MISMATCH_PCT = 0.5;
const MIN_COLOUR_WITHIN_3_PCT = 99;
const MAX_ALPHA_P99 = 0.02;

type Comparison = { coverageMismatchPctOfUnion: number; colourWithin3Pct: number; alphaRelDiffP99: number };
const agrees = (c: Comparison) => c.coverageMismatchPctOfUnion <= MAX_COVERAGE_MISMATCH_PCT && c.colourWithin3Pct >= MIN_COLOUR_WITHIN_3_PCT && c.alphaRelDiffP99 <= MAX_ALPHA_P99;

test('TestR50_elder_aux_tiles_of_mixed_sizes_read_back_to_the_same_aux_base_as_full_square_tiles_and_wrong_reads_are_caught', async ({ page }) => {
  test.setTimeout(600000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const report = await page.evaluate(([size, gain]) => window.harness.runFillRoundTrip('kroot_elder_1model.glb', size as number, gain as number), [ATLAS_PX, REQUIRED_GAIN_PCT] as const);
  expect(report.ok, report.errorMessage).toBe(true);
  console.log(JSON.stringify(report, null, 2));

  expect(report.fillPlaced).toBeGreaterThan(0);
  expect(report.skippedMatches).toBe(true);
  expect(report.fillVsReference!.redSpreadA).toBeGreaterThan(100); // the pattern really reached the base
  expect(agrees(report.fillVsReference!)).toBe(true);
  expect(agrees(report.shiftedCropVsReference!)).toBe(false);
  expect(agrees(report.ignoredTrimVsReference!)).toBe(false);
});

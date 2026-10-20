import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual: the pictures behind fillRoundTrip.spec.ts. Writes research/live/fill-roundtrip-<px>/: the grey snapshot atlas of the fill
// layout, the pattern image fed back as the returned image, and the aux bases (UV space) of the fill layout, the full-square
// reference and the ignored-trim control. Needs the real GPU.
// Run: npx playwright test -c playwright.manual.config.ts fillRoundTripImages
const ATLAS_PX = 2048;
const REQUIRED_GAIN_PCT = 0.5;

test('TestR50_manual_write_the_pictures_of_the_aux_fill_round_trip', async ({ page }) => {
  test.setTimeout(600000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const folder = `research/live/fill-roundtrip-${ATLAS_PX}`;
  mkdirSync(folder, { recursive: true });

  const snapshot = await page.evaluate(([size, gain]) => window.harness.runFillExperiment('kroot_elder_1model.glb', size as number, gain as number), [ATLAS_PX, REQUIRED_GAIN_PCT] as const);
  expect(snapshot.ok, snapshot.errorMessage).toBe(true);
  writeFileSync(`${folder}/1-snapshot-atlas.png`, Buffer.from(snapshot.pngBase64!, 'base64'));

  const trip = await page.evaluate(([size, gain]) => window.harness.runFillRoundTrip('kroot_elder_1model.glb', size as number, gain as number, true), [ATLAS_PX, REQUIRED_GAIN_PCT] as const);
  expect(trip.ok, trip.errorMessage).toBe(true);
  writeFileSync(`${folder}/2-pattern-returned-image.png`, Buffer.from(trip.images!.patternImage, 'base64'));
  writeFileSync(`${folder}/3-aux-base-fill-layout.png`, Buffer.from(trip.images!.fillAuxBase, 'base64'));
  writeFileSync(`${folder}/4-aux-base-reference.png`, Buffer.from(trip.images!.referenceAuxBase, 'base64'));
  writeFileSync(`${folder}/5-aux-base-ignored-trim-control.png`, Buffer.from(trip.images!.ignoredTrimAuxBase, 'base64'));
  writeFileSync(`${folder}/6-bake-fill-layout.png`, Buffer.from(trip.images!.fillBake, 'base64'));
  writeFileSync(`${folder}/8-projected-back-snapshot-atlas.png`, Buffer.from(trip.images!.fillProjectedAtlas, 'base64'));
  console.log(`silhouette mismatch grey vs projected: ${trip.silhouetteMismatchPct}%`);
});

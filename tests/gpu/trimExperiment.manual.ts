import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual experiment for the trimmed atlas (engine R4, R49): sub-window render, pad-back, texel sizes and a bake round trip.
// Needs the real GPU. Run: TRIM_LABEL=share04 npx playwright test -c playwright.manual.config.ts trimExperiment
// Writes research/live/trim-experiment/<label>.json.
const MODEL = process.env['TRIM_MODEL'] ?? 'kroot_elder_1model.glb';
const ATLAS_PX = Number(process.env['TRIM_ATLAS_PX'] ?? '2048');
const BAKES = (process.env['TRIM_BAKES'] ?? '1024,2048,4096').split(',').map(Number);
const LABEL = process.env['TRIM_LABEL'] ?? 'run';

test.setTimeout(600_000);

test('trimmed atlas experiment', async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const report = await page.evaluate(([model, atlas, bakes]) => window.harness.runTrimExperiment(model as string, atlas as number, bakes as number[]), [MODEL, ATLAS_PX, BAKES] as const);
  mkdirSync('research/live/trim-experiment', { recursive: true });
  writeFileSync(`research/live/trim-experiment/${LABEL}.json`, JSON.stringify(report, null, 2));
  expect(report.ok, report.errorMessage).toBe(true);
});

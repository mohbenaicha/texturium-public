import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual experiment: scale each trimmed core tile up to its appointed area (engine R49 rework). Needs the real GPU.
// Run: npx playwright test -c playwright.manual.config.ts scaleUpExperiment   Writes research/live/trim-experiment/scaleup.json.
const MODEL = process.env['TRIM_MODEL'] ?? 'kroot_elder_1model.glb';
const ATLAS_PX = Number(process.env['TRIM_ATLAS_PX'] ?? '2048');
const BAKES = (process.env['TRIM_BAKES'] ?? '2048,4096').split(',').map(Number);

test.setTimeout(900_000);

test('scale-up experiment', async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const report = await page.evaluate(([model, atlas, bakes]) => window.harness.runScaleUpExperiment(model as string, atlas as number, bakes as number[]), [MODEL, ATLAS_PX, BAKES] as const);
  mkdirSync('research/live/trim-experiment', { recursive: true });
  writeFileSync('research/live/trim-experiment/scaleup.json', JSON.stringify(report, null, 2));
  expect(report.ok, report.errorMessage).toBe(true);
});

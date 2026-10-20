import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual proof of concept: fill the empty space of the capture atlas with the next-best aux views, then cut every tile back out of
// the composite and compare. Writes research/live/fill-experiment-<px>/atlas.png and report.json. Needs the real GPU.
// Run: ATLAS_PX=1024 REQUIRED_GAIN=0.5 npx playwright test -c playwright.manual.config.ts fillExperiment
const MODEL = process.env['ATLAS_MODEL'] ?? 'kroot_elder_1model.glb';
const ATLAS_PX = Number(process.env['ATLAS_PX'] ?? '1024');
const REQUIRED_GAIN = Number(process.env['REQUIRED_GAIN'] ?? '0.5');

test('TestR50_manual_fill_the_atlas_with_extra_aux_views', async ({ page }) => {
  test.setTimeout(600000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const report = await page.evaluate(([model, size, gain]) => window.harness.runFillExperiment(model as string, size as number, gain as number), [MODEL, ATLAS_PX, REQUIRED_GAIN] as const);
  expect(report.ok, report.errorMessage).toBe(true);
  const folder = `research/live/fill-experiment-${ATLAS_PX}`;
  mkdirSync(folder, { recursive: true });
  const { pngBase64, ...summary } = report;
  writeFileSync(`${folder}/atlas.png`, Buffer.from(pngBase64!, 'base64'));
  writeFileSync(`${folder}/report.json`, JSON.stringify(summary, null, 2));
});

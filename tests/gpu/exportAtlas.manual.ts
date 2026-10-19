import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual fixture export: the atlas PNG and the records of a fixture model, written to research/live/<name>/ for the live provider runs
// (scripts/liveGenerate). Needs the real GPU. Run: ATLAS_MODEL=kroot_elder_1model.glb ATLAS_PX=1024 npx playwright test -c playwright.manual.config.ts exportAtlas
const MODEL = process.env['ATLAS_MODEL'] ?? 'kroot_elder_1model.glb';
const ATLAS_PX = Number(process.env['ATLAS_PX'] ?? '1024');

test('export the atlas of a fixture model', async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const exported = await page.evaluate(([model, size]) => window.harness.exportAtlasFixture(model as string, size as number), [MODEL, ATLAS_PX] as const);
  expect(exported.ok, exported.errorMessage).toBe(true);
  const folder = `research/live/${MODEL.replace(/\.glb$/, '')}-${ATLAS_PX}`;
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/atlas.png`, Buffer.from(exported.pngBase64!, 'base64'));
  writeFileSync(`${folder}/atlas.json`, JSON.stringify({ model: MODEL, atlasPx: ATLAS_PX, uvSource: exported.uvSource, atlas: exported.atlas, cameras: exported.cameras, selection: exported.selection }, null, 2));
});

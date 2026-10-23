import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual: reprojects the returned images saved by live runs, with no new API calls. For each research/live/<atlas>/runs/<run>/image.png it
// opens a projection session on the atlas records in <atlas>/atlas.json, bakes, and writes <run>/reproject/: bake.png (the UV texture)
// and the model rendered with that bake from the six core cameras and four 3/4 views. Needs the real GPU.
// Run: npx playwright test -c playwright.manual.config.ts reprojectSavedImages
// Optional: SAVED_ATLAS=<atlas folder name> limits it to one atlas folder; BAKE_PX (default 2048).
const LIVE = 'research/live';
const BAKE_PX = Number(process.env['BAKE_PX'] ?? '2048');
const ONLY = process.env['SAVED_ATLAS'];

test('reproject the saved live images onto the model and save the bakes', async ({ page }) => {
  test.setTimeout(1_200_000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const atlases = readdirSync(LIVE, { withFileTypes: true }).filter((entry) => entry.isDirectory() && existsSync(`${LIVE}/${entry.name}/atlas.json`) && existsSync(`${LIVE}/${entry.name}/runs`) && (ONLY === undefined || entry.name === ONLY));
  for (const atlas of atlases) {
    const records = JSON.parse(readFileSync(`${LIVE}/${atlas.name}/atlas.json`, 'utf8')) as { model: string; atlas: unknown; cameras: unknown };
    for (const run of readdirSync(`${LIVE}/${atlas.name}/runs`, { withFileTypes: true })) {
      const imagePath = `${LIVE}/${atlas.name}/runs/${run.name}/image.png`;
      if (!run.isDirectory() || !existsSync(imagePath)) continue;
      const base64 = readFileSync(imagePath).toString('base64');
      const result = await page.evaluate(([model, set, image, size]) => window.harness.bakeSavedImage(model as string, set as never, image as string, size as number), [records.model, { atlas: records.atlas, cameras: records.cameras }, base64, BAKE_PX] as const);
      expect(result.ok, `${atlas.name}/${run.name}: ${result.errorMessage}`).toBe(true);
      const folder = `${LIVE}/${atlas.name}/runs/${run.name}/reproject`;
      mkdirSync(folder, { recursive: true });
      writeFileSync(`${folder}/bake.png`, Buffer.from(result.bakePngBase64!, 'base64'));
      for (const view of result.viewPngBase64!) writeFileSync(`${folder}/${view.name}.png`, Buffer.from(view.pngBase64, 'base64'));
      writeFileSync(`${folder}/fill-stats.json`, JSON.stringify(result.fillStats, null, 2));
      console.log(`${atlas.name}/${run.name}: ${folder}`);
    }
  }
});

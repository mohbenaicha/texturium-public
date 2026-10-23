import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual: reprojects the returned images saved by live runs, with no new API calls. For each research/live/<atlas>/runs/<run>/image.png it
// opens a projection session on the atlas records in <atlas>/atlas.json, bakes, and writes research/live/reprojections/ (one flat folder):
// <atlas>__<run>__NN-<picture>: 00 the returned image, 01 the bake (UV texture), then the model rendered with that bake from the six
// core cameras and four 3/4 views, and the fill stats. Needs the real GPU.
// Run: npx playwright test -c playwright.manual.config.ts reprojectSavedImages
// Optional: SAVED_ATLAS=<atlas folder name> limits it to one atlas folder; BAKE_PX (default 2048).
const LIVE = 'research/live';
const OUT = `${LIVE}/reprojections`;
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
      // One flat folder, one file per picture: names sort by run, then by the order the pictures are best looked at.
      mkdirSync(OUT, { recursive: true });
      const label = `${atlas.name.replace(/^kroot_elder_1model-/, '')}__${run.name}`;
      copyFileSync(imagePath, `${OUT}/${label}__00-returned-image.png`);
      writeFileSync(`${OUT}/${label}__01-bake.png`, Buffer.from(result.bakePngBase64!, 'base64'));
      const views = result.viewPngBase64!;
      views.forEach((view, index) => writeFileSync(`${OUT}/${label}__${String(index + 2).padStart(2, '0')}-${view.name}.png`, Buffer.from(view.pngBase64, 'base64')));
      writeFileSync(`${OUT}/${label}__${String(views.length + 2).padStart(2, '0')}-fill-stats.json`, JSON.stringify(result.fillStats, null, 2));
      console.log(`${label}: ${OUT}`);
    }
  }
});

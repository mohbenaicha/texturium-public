import { writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Compositing R54: bakes the lit ball of every material into the shipped sheet and its manifest. Needs the real GPU; run it again when base-materials.json changes.
// Run: npx playwright test -c playwright.manual.config.ts bakeMaterialBalls
const CELL = 64;
const COLUMNS = 32;
const QUALITY = 0.8;
const FOLDER = 'src/materialgen/compositing/atlas';

test('bake the material ball sheet', async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const baked = await page.evaluate(([cell, columns, quality]) => window.harness.bakeMaterialBalls(cell as number, columns as number, quality as number), [CELL, COLUMNS, QUALITY] as const);
  expect(baked.ok, baked.errorMessage).toBe(true);
  writeFileSync(`${FOLDER}/material_balls.webp`, Buffer.from(baked.webpBase64!, 'base64'));
  writeFileSync(`${FOLDER}/material_balls.json`, `${JSON.stringify({ cell: CELL, columns: COLUMNS, names: baked.names })}\n`);
  console.log(`material_balls.webp: ${baked.bytes} bytes, ${baked.names!.length} balls`);
});

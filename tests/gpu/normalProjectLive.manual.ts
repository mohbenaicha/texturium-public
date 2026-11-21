import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual live check of the normal-map run (normal-map N8): one real run on the kroot elder fixture, 1K, sunburst, through the app's own run function and project store. It spends money
// (one image call; the key comes from OPEN_AI_KEY / OPENAI_API_KEY and is never printed or written). The source albedo is the earlier live bake
// docs/live/reprojections/1024-gap1__openai-sunburst-low-1__01-bake.png (no spend for it). Informational: nothing here fails on how good the map is, only on the run itself.
//   LIVE_QUALITY=low|medium (default low; Gemini: minimal|medium|high)   LIVE_DETAIL=1..4 (default 2)   LIVE_RUN=<folder name>
//   LIVE_PROVIDER=openai|gemini   LIVE_MODEL=<model id>   LIVE_ALBEDO=<square albedo png to send>
// Run: npx playwright test -c playwright.manual.config.ts normalProjectLive
const QUALITY = process.env['LIVE_QUALITY'] ?? 'low';
const DETAIL = Number(process.env['LIVE_DETAIL'] ?? '2') as 1 | 2 | 3 | 4;
const RUN = process.env['LIVE_RUN'] ?? `normal-run-${QUALITY}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const OUT = `docs/live/${RUN}`;
const ALBEDO = process.env['LIVE_ALBEDO'] ?? 'docs/live/reprojections/1024-gap1__openai-sunburst-low-1__01-bake.png';
const PROVIDER = (process.env['LIVE_PROVIDER'] ?? 'openai') as 'openai' | 'gemini'; // LIVE_PROVIDER=gemini reads GEMINI_API_KEY
const MODEL = process.env['LIVE_MODEL'] ?? 'gpt-image-2.5-sunburst';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test(`normal map live run (${QUALITY}, detail ${DETAIL})`, async ({ page }) => {
  test.setTimeout(600_000);
  const apiKey = PROVIDER === 'gemini' ? process.env['GEMINI_API_KEY'] : (process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY']);
  if (!apiKey) throw new Error(`no ${PROVIDER} key in the environment`);
  const albedoBase64 = readFileSync(ALBEDO).toString('base64');
  const result = await page.evaluate((args) => window.harness.runLiveNormal(args), { apiKey, albedoBase64, quality: QUALITY, detail: DETAIL, provider: PROVIDER, modelId: MODEL });
  mkdirSync(OUT, { recursive: true });
  if (result.returnedBase64 !== '') writeFileSync(`${OUT}/returned-normal.${result.returnedMime.includes('jpeg') ? 'jpg' : 'png'}`, Buffer.from(result.returnedBase64, 'base64'));
  const { returnedBase64, ...summary } = result;
  void returnedBase64;
  writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));

  expect(result.errorMessage).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(Math.abs(result.returnedSize.width / result.returnedSize.height - 1)).toBeLessThanOrEqual(0.01); // R9: square within 1%
});

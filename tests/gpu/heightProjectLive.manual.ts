import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual proof of concept: a greyscale HEIGHT map from the upright island sheet (research/normal-map-demo), one real call. It spends money (the key comes from the environment and is never
// printed or written). The normals are then computed from the returned height by research/normal-map-demo/height-to-normal.cjs.
//   LIVE_PROVIDER=openai|gemini   LIVE_MODEL=<id>   LIVE_QUALITY=<level>   LIVE_ALBEDO=<sheet png>   LIVE_RUN=<folder name>
// Run: npx playwright test -c playwright.manual.config.ts heightProjectLive
const PROVIDER = (process.env['LIVE_PROVIDER'] ?? 'gemini') as 'openai' | 'gemini';
const MODEL = process.env['LIVE_MODEL'] ?? 'gemini-nano-banana-2.1';
const QUALITY = process.env['LIVE_QUALITY'] ?? 'minimal';
const ALBEDO = process.env['LIVE_ALBEDO'] ?? 'research/normal-map-demo/upright/albedo-upright.png';
const OUT = `docs/live/${process.env['LIVE_RUN'] ?? `height-${new Date().toISOString().replace(/[:.]/g, '-')}`}`;

const PROMPT = [
  'The picture is a texture sheet: separate pieces of a 3D model laid flat on a black background.',
  'Make a greyscale HEIGHT map of it. Pure black is the lowest point, pure white is the highest point, and mid grey (128) is a flat surface at neutral height.',
  'Read the relief from the visible features: raised rivets, studs, dents, scratches, wrinkles, folds, creases, plates and seams, the way the real surface would stand out or sink in.',
  'Colour patterns are paint, not relief: stripes, checkers, stains and colour differences on a flat surface stay flat. Do not paint lighting or shadows.',
  'Keep every piece exactly where it is, with the same outline, size and rotation. Fill the empty background with flat mid grey. Output greyscale only, no colour, no text.',
].join(' ');

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test(`height map live run (${PROVIDER} ${MODEL} ${QUALITY})`, async ({ page }) => {
  test.setTimeout(600_000);
  const apiKey = PROVIDER === 'gemini' ? process.env['GEMINI_API_KEY'] : (process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY']);
  if (!apiKey) throw new Error(`no ${PROVIDER} key in the environment`);
  const albedoBase64 = readFileSync(ALBEDO).toString('base64');
  const result = await page.evaluate((args) => window.harness.runLiveHeight(args), { apiKey, albedoBase64, quality: QUALITY, provider: PROVIDER, modelId: MODEL, prompt: PROMPT });
  mkdirSync(OUT, { recursive: true });
  if (result.returnedBase64 !== '') writeFileSync(`${OUT}/returned-height.${result.returnedMime.includes('jpeg') ? 'jpg' : 'png'}`, Buffer.from(result.returnedBase64, 'base64'));
  const { returnedBase64, ...summary } = result;
  void returnedBase64;
  writeFileSync(`${OUT}/summary.json`, JSON.stringify({ ...summary, prompt: PROMPT }, null, 2));
  expect(result.errorMessage).toBeUndefined();
  expect(result.ok).toBe(true);
});

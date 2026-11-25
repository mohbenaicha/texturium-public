import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual live check of the projection mask run (mask-generation G12) and Bake masks (mask-mode K14): one real run on the kroot elder fixture, 1K, sunburst, through the app's
// own flow, adapters, project store and masks controller. It spends money (one describe call and one image call; the key comes from OPEN_AI_KEY / OPENAI_API_KEY and is never
// printed or written). The source albedo is the earlier live bake docs/live/reprojections/1024-gap1__openai-sunburst-low-1__01-bake.png (no spend for it).
//   LIVE_QUALITY=low|medium (default low)   LIVE_RUN=<folder name>
// Run: npx playwright test -c playwright.manual.config.ts masksProjectLive
const QUALITY = process.env['LIVE_QUALITY'] ?? 'low';
const RUN = process.env['LIVE_RUN'] ?? `masks-run-${QUALITY}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const OUT = `docs/live/${RUN}`;
const ALBEDO = 'docs/live/reprojections/1024-gap1__openai-sunburst-low-1__01-bake.png';

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

test(`masks project live run (${QUALITY})`, async ({ page }) => {
  test.setTimeout(600_000);
  const replaying = process.env['LIVE_REPLAY'] === '1'; // no spend: the saved describe replies and returned image of docs/live/masks-reuse-low-1 stand in for the providers
  const apiKey = replaying ? 'replay' : (process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY']);
  if (!apiKey) throw new Error('no OpenAI key in the environment');
  const albedoBase64 = readFileSync(ALBEDO).toString('base64');
  const saved = replaying ? JSON.parse(readFileSync('docs/live/masks-reuse-low-1/summary.json', 'utf8')) as { components: unknown[]; rerun: { describeCalls: { reply: string }[] } } : null;
  const replay = saved === null ? undefined : {
    describeReplies: [JSON.stringify(saved.components), saved.rerun.describeCalls[0]!.reply],
    imageBase64: readFileSync('docs/live/masks-reuse-low-1/returned-image.png').toString('base64'),
  };
  const result = await page.evaluate((args) => window.harness.runLiveMasksProject(args), { apiKey, albedoBase64, quality: QUALITY, rerun: process.env['LIVE_RERUN'] === '1', ...(replay === undefined ? {} : { replay }) });
  mkdirSync(OUT, { recursive: true });
  const write = (name: string, text: string): void => {
    if (text !== '') writeFileSync(`${OUT}/${name}`, Buffer.from(text, 'base64'));
  };
  write('labelled-sheet.png', result.sheetBase64);
  write('atlas.png', result.atlasBase64);
  write(`returned-image.${result.returnedMime.includes('jpeg') ? 'jpg' : 'png'}`, result.returnedBase64);
  write('bake-rough.png', result.bake?.roughBase64 ?? '');
  write('bake-metal.png', result.bake?.metalBase64 ?? '');
  write('bake-labels-preview.png', result.bake?.labelsBase64 ?? '');
  const { sheetBase64, atlasBase64, returnedBase64, ...summary } = result;
  void sheetBase64; void atlasBase64; void returnedBase64;
  if (summary.bake) {
    const { roughBase64, metalBase64, labelsBase64, ...bake } = summary.bake;
    void roughBase64; void metalBase64; void labelsBase64;
    summary.bake = bake as typeof summary.bake;
  }
  writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));

  expect(result.errorMessage, `step ${result.errorStep}`).toBeUndefined();
  expect(result.ok).toBe(true);
  expect(result.components.length).toBeGreaterThanOrEqual(2); // G12: components 2..10
  expect(result.components.length).toBeLessThanOrEqual(10);
  expect(result.bake).toBeDefined();
  for (const label of result.bake!.usedLabels.filter((used) => used !== 255)) expect(result.bake!.paletteLabels).toContain(label); // K14: labels contain only used palette entries
});

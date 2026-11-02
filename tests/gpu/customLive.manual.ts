import { mkdirSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

// Manual live check of custom generation (tasks C12, C1): a real custom run per preset on gpt-image-2.5-sunburst, low quality, 1K, through the
// app's own flow and adapters. It spends money (the key comes from OPEN_AI_KEY and is never printed or written). Results go to
// research/live/custom/<run>/: the summary, each sheet's snapshot and returned image.
//   PRESETS=default,two-two-two,three-images   (the default; any subset)
// Run: npx playwright test -c playwright.manual.config.ts customLive
const PRESETS = (process.env['PRESETS'] ?? 'default,two-two-two,three-images').split(',') as ('default' | 'two-two-two' | 'three-images')[];
const RUN = process.env['LIVE_RUN'] ?? new Date().toISOString().replace(/[:.]/g, '-');
const OUT = `research/live/custom/${RUN}`;
const ASPECT_TOLERANCE = 0.01; // the same as validateReturned's: a returned image's aspect may differ from the sent canvas's by 1%, relative

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

for (const preset of PRESETS) {
  test(`custom live run: preset ${preset}`, async ({ page }) => {
    test.setTimeout(600_000);
    const apiKey = process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY'];
    if (!apiKey) throw new Error('no OpenAI key in the environment');
    const result = await page.evaluate((args) => window.harness.runLiveCustomPreset(args), { apiKey, preset });
    const folder = `${OUT}/${preset}`;
    mkdirSync(folder, { recursive: true });
    const lines = result.sheets.map((sheet) => ({ index: sheet.index, canvas: sheet.canvas, image: `${sheet.imageWidth}x${sheet.imageHeight}`, canvasAspect: sheet.canvas.width / sheet.canvas.height, imageAspect: sheet.imageWidth / sheet.imageHeight }));
    for (const sheet of result.sheets) {
      const extension = sheet.mimeType.includes('jpeg') ? 'jpg' : 'png';
      writeFileSync(`${folder}/sheet${sheet.index}-snapshot.png`, Buffer.from(sheet.snapshotBase64, 'base64'));
      writeFileSync(`${folder}/sheet${sheet.index}-returned.${extension}`, Buffer.from(sheet.imageBase64, 'base64'));
    }
    writeFileSync(`${folder}/summary.json`, JSON.stringify({ ...result, sheets: lines }, null, 2));

    expect(result.errorMessage, `step ${result.errorStep}`).toBeUndefined();
    expect(result.ok).toBe(true);
    expect(result.sessionPhase).toBe('ready');
    for (const sheet of result.sheets) {
      const sentAspect = sheet.canvas.width / sheet.canvas.height;
      expect(Math.abs(sheet.imageWidth / sheet.imageHeight - sentAspect) / sentAspect).toBeLessThanOrEqual(ASPECT_TOLERANCE); // the app's own rule (validateReturned): relative difference at most 1%
    }
  });
}

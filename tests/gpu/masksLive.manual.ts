import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from '@playwright/test';

// Manual live masks experiments (MASK-1 to MASK-4, research/masks-experiments/plan.md): one masks-only run (describe step, then the decomposition image)
// per albedo and image model, through the app's own run, adapters and masks steps. It spends money (the keys come from OPEN_AI_KEY / OPENAI_API_KEY and
// GEMINI_API_KEY and are never printed or written). Results go to research/masks-experiments/<run>/<albedo>-<model>/.
//   MASKS_MODELS=openai,gemini   (default; any subset)   MASKS_ALBEDOS=stone,metal   (default; any subset)
// Run: npx playwright test -c playwright.manual.config.ts masksLive
const DUMPS = 'C:/Users/Moham/Desktop/dumps';
const ALBEDOS: Record<string, string> = { stone: `${DUMPS}/Jungle 7 - Jungle Stone/albedo.png`, metal: `${DUMPS}/Free - Corrugated Metal/albedo.png` };
const IMAGE_MODELS = {
  openai: { provider: 'openai', modelId: 'gpt-image-2.6-sunburst', resolutionKey: '1K', quality: 'medium' },
  gemini: { provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey: '1K', quality: 'minimal' },
} as const;
const DESCRIBE = { provider: 'openai', modelId: 'gpt-6-luna', level: null } as const;
const MODELS = (process.env['MASKS_MODELS'] ?? 'openai,gemini').split(',') as Array<keyof typeof IMAGE_MODELS>;
const NAMES = (process.env['MASKS_ALBEDOS'] ?? 'stone,metal').split(',');
const RUN = process.env['MASKS_RUN'] ?? new Date().toISOString().replace(/[:.]/g, '-');

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

for (const name of NAMES) {
  for (const model of MODELS) {
    test(`masks live: ${name} with ${model}`, async ({ page }) => {
      test.setTimeout(600_000);
      const openai = process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY'];
      const gemini = process.env['GEMINI_API_KEY'];
      if (!openai) throw new Error('no OpenAI key in the environment (the describe step needs it)');
      if (model === 'gemini' && !gemini) throw new Error('no Gemini key in the environment');
      const albedoBase64 = readFileSync(ALBEDOS[name]!).toString('base64');
      const result = await page.evaluate((args) => window.harness.runLiveMasks(args), {
        keys: { openai, ...(gemini ? { gemini } : {}) },
        albedoBase64,
        image: IMAGE_MODELS[model],
        describe: DESCRIBE,
        size: 1024,
      });
      const folder = `research/masks-experiments/${RUN}/${name}-${model}`;
      mkdirSync(folder, { recursive: true });
      if (result.referenceBase64) writeFileSync(`${folder}/albedo-reference.png`, Buffer.from(result.referenceBase64, 'base64'));
      if (result.returned) writeFileSync(`${folder}/decomposition.${result.returned.mimeType.includes('jpeg') ? 'jpg' : 'png'}`, Buffer.from(result.returned.base64, 'base64'));
      if (result.labelsBase64) writeFileSync(`${folder}/labels.png`, Buffer.from(result.labelsBase64, 'base64'));
      const { returned } = result;
      const summary = { ...result, referenceBase64: undefined, labelsBase64: undefined, returned: returned && { width: returned.width, height: returned.height, mimeType: returned.mimeType } };
      writeFileSync(`${folder}/summary.json`, JSON.stringify(summary, null, 2));
    });
  }
}

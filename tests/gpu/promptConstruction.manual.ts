import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from '@playwright/test';
import { buildEnhancerText } from '../../src/generation/prompts/buildEnhancerText';
import { buildImagePrompt } from '../../src/generation/prompts/buildImagePrompt';
import { recipeForChannel } from '../../src/generation/prompts/mapRecipes';

// Manual live check of the prompt construction (generate R30-R35). It spends a few text calls; keys come from OPEN_AI_KEY and GEMINI_API_KEY
// and are never printed or written. Each case sends the real built enhancer text with the real atlas through the app's adapters, then
// shows the framed image prompt built from the answer. Results go to research/live/probes/<run>/prompt-construction/.
// Run: npx playwright test -c playwright.manual.config.ts promptConstruction
const RUN = process.env['PROBE_RUN'] ?? new Date().toISOString().replace(/[:.]/g, '-');
const OUT = `research/live/probes/${RUN}/prompt-construction`;
const recipe = recipeForChannel('albedo');

const MODELS = [
  { name: 'kroot', folder: 'research/live/kroot_elder_1model-1024-gap1', prompt: 'The subject is green lizard like humanoid. It has a boney jaw, no teeth, black hair dreadlocks tied together in a brown hair tie. The subject is wearing cloth rag and has wrinkly dark streaky green skin with clear contrasts and is holding a wooden stick. The subject has black nails and red eyes. The subject is wearing a chain of rope holding bones together resembling a ladder. The subject is dirty, and torn robe. Rich color detail.' },
  { name: 'skarrik', folder: 'research/live/T-skarrik-21k-1024', prompt: 'A green-skinned orc soldier in heavy brown leather and worn grey metal armour, red eyes, carrying a curved blade, with a gas tank on its back. Dirty and battle-worn.' },
] as const;
const ENHANCERS = [
  { provider: 'openai', model: 'gpt-6-luna' },
  { provider: 'gemini', model: 'gemini-3.8-flash' },
] as const;
const LIGHTING_WORDS = /\b(shadows?|highlights?|specular|shin(y|e|es)|reflect\w*|lit|lighting|glossy)\b/gi;
// An answer that repeats the instructions: rule words, a list, or the instruction's own phrases.
const ECHO = /(\brules?\b|following these|100 words|never the sheet|count each feature|plain grey|^\s*[-*] )/im;

const keyFor = (provider: 'openai' | 'gemini'): string => {
  const key = provider === 'openai' ? (process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY']) : process.env['GEMINI_API_KEY'];
  if (!key) throw new Error(`no key in the environment for ${provider}`);
  return key;
};

test('prompt construction: the enhancer on the fixture atlases', async ({ page }) => {
  test.setTimeout(900_000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  mkdirSync(OUT, { recursive: true });
  const summary: string[] = ['# Prompt construction live check', '', `Recipe: albedo. Atlas folders: ${MODELS.map((model) => model.folder).join(', ')}.`, ''];
  for (const model of MODELS) {
    const atlasBase64 = readFileSync(`${model.folder}/atlas.png`).toString('base64');
    for (const enhancer of ENHANCERS) {
      for (const kind of ['user-prompt', 'empty-prompt'] as const) {
        const prompt = kind === 'user-prompt' ? model.prompt : '';
        const outcome = await page.evaluate((args) => window.harness.runEnhanceProbe(args), { provider: enhancer.provider, apiKey: keyFor(enhancer.provider), model: enhancer.model, prompt, atlasBase64 });
        const label = `${model.name}-${enhancer.model}-${kind}`;
        const text = outcome.text ?? '';
        const lighting = text.match(LIGHTING_WORDS)?.join(', ') ?? 'none';
        const echoed = ECHO.test(text) ? 'YES' : 'no';
        summary.push(`## ${label}`, '', `Enhancer: ${outcome.ok ? 'ok' : `failed ${outcome.error?.category}`}. Lighting words in the answer: ${lighting}. Instructions echoed: ${echoed}.`, '', '**User prompt**', '', prompt === '' ? '(empty)' : prompt, '', '**Enhancer answer (spec C)**', '', text || '(none)', '');
        if (outcome.ok) summary.push('**Image prompt built from it (no references)**', '', '```', buildImagePrompt({ recipe, description: text, referenceCount: 0 }), '```', '');
        console.log(`${label}: ${outcome.ok ? `ok, lighting words: ${lighting}, echo: ${echoed}` : `failed ${outcome.error?.category}`}`);
      }
    }
  }
  summary.push('## Enhancer request text sent (user prompt = kroot example)', '', '```', buildEnhancerText(recipe, MODELS[0].prompt), '```', '');
  writeFileSync(`${OUT}/summary.md`, summary.join('\n'));
});

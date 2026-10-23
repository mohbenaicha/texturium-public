import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import type { ProbeOutcome } from './liveProbeHarness';

// Manual live probes (they spend money; keys come from OPEN_AI_KEY and GEMINI_API_KEY and are never printed or written). They run
// through the app's own browser adapters, so they also show whether a real browser POST works. Results go to research/live/probes/<run>/.
//   PROBE=enhance   the prompt enhancers: does the text model see the atlas? (12 text calls)
//   PROBE=refs      reference images: OpenAI single reference, no-reference control, two references; Gemini two references (PROBE_GEMINI=0 skips it)
//   PROBE=all       both (the default)
// Run: npx playwright test -c playwright.manual.config.ts liveProbes
const PROBE = process.env['PROBE'] ?? 'all';
const WITH_GEMINI_IMAGE = process.env['PROBE_GEMINI'] !== '0';
const ATLAS_FOLDER = 'research/live/kroot_elder_1model-1024-gap1';
const RUN = process.env['PROBE_RUN'] ?? new Date().toISOString().replace(/[:.]/g, '-');
const OUT = `research/live/probes/${RUN}`;

// Two descriptions of the same figure that leave out different things. The name of the character is never given.
const DESCRIPTIONS = [
  { name: 'omits-staff-and-hair', prompt: 'A hunched alien elder with green scaly skin and a long snout, wearing a tattered cloak decorated with bones.', missing: { staff: /\b(staff|stick|pole|cane|walking)\b/i, hair: /\b(quills?|hair|dreadlocks?|spikes?|crest|mohawk|mane|feathers?)\b/i } },
  { name: 'omits-bones-and-cloak', prompt: 'A hunched alien elder with green scaly skin and a long snout, with dark quills on its head, leaning on a wooden staff.', missing: { bones: /\b(bones?|ribs?|skeletal|skeleton)\b/i, cloak: /\b(cloak|robe|cape|poncho|garment|rags?)\b/i } },
];
// The wording tried against the app's own: it says the views are one object, to count each feature once and not to describe the sheet.
const CANDIDATE_INSTRUCTION =
  'Enhance this user prompt by describing what you see in the 3D image snapshots provided. The snapshots are several views of one single object, laid out on one sheet: describe that one object, never the sheet or its views, and count each feature once however many views show it (an object with one staff has one staff). Mention features and where they lie relative to the overall model (e.g. left, right, top, front, back). Describe each feature briefly without over-interpreting or over-complicating. Mention multiple instances only when the object itself has several (e.g. left hand and right hand, two windows). Keep the overall description to 100 words or less.';
const LAYOUT_WORDS = /\b(views?|angles?|sheet|composite|snapshots?|panels?)\b/gi;
const ENHANCERS = [
  { provider: 'openai', model: 'gpt-6-luna' },
  { provider: 'gemini', model: 'gemini-3.8-flash' },
  { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
] as const;

const REFERENCE_PROMPT = 'The first image is a grey-shaded view of a 3D model. Redo it as a fully textured image of the same model in the same pose and shape. Apply the pattern shown in the second image as the texture of the model\'s cloak. Everything else keeps natural colours.';
const CONTROL_PROMPT = 'The image is a grey-shaded view of a 3D model. Redo it as a fully textured image of the same model in the same pose and shape. Texture the cloak. Everything else keeps natural colours.';
const TWO_REFERENCES_PROMPT = 'The first image is a grey-shaded view of a 3D model. Redo it as a fully textured image of the same model in the same pose and shape. Apply the pattern shown in the second image as the texture of the model\'s cloak, and the pattern shown in the third image as the texture of the model\'s skin.';

const keyFor = (provider: 'openai' | 'gemini'): string => {
  const key = provider === 'openai' ? (process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY']) : process.env['GEMINI_API_KEY'];
  if (!key) throw new Error(`no key in the environment for ${provider}`);
  return key;
};

function saveOutcome(folder: string, request: Record<string, unknown>, outcome: ProbeOutcome): void {
  mkdirSync(folder, { recursive: true });
  writeFileSync(`${folder}/request.json`, JSON.stringify(request, null, 2));
  // The raw body of an image answer is the image again, so it is kept only when the call failed.
  const http = outcome.http.map(({ rawBody, ...rest }) => ({ ...rest, bytes: rawBody.length }));
  writeFileSync(`${folder}/http.json`, JSON.stringify(http, null, 2));
  if (!outcome.ok || outcome.text !== undefined) writeFileSync(`${folder}/raw-response.json`, outcome.http.map((entry) => entry.rawBody).join('\n'));
  if (outcome.text !== undefined) writeFileSync(`${folder}/text.txt`, outcome.text);
  if (outcome.imageBase64 !== undefined) writeFileSync(`${folder}/image.${outcome.mimeType === 'image/jpeg' ? 'jpg' : outcome.mimeType === 'image/webp' ? 'webp' : 'png'}`, Buffer.from(outcome.imageBase64, 'base64'));
  if (outcome.error) writeFileSync(`${folder}/error.json`, JSON.stringify(outcome.error, null, 2));
}

test('live probes through the browser adapters', async ({ page }) => {
  test.setTimeout(1_800_000);
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
  const atlasBase64 = readFileSync(`${ATLAS_FOLDER}/atlas.png`).toString('base64');
  const records = JSON.parse(readFileSync(`${ATLAS_FOLDER}/atlas.json`, 'utf8')) as { cameras: { cropRect: { x: number; y: number; w: number; h: number } }[] };
  const pictures = await page.evaluate(([atlas, crop]) => window.harness.makeProbePictures(atlas as string, crop as never), [atlasBase64, records.cameras[0]!.cropRect] as const);
  mkdirSync(`${OUT}/pictures`, { recursive: true });
  for (const [name, base64] of Object.entries(pictures)) writeFileSync(`${OUT}/pictures/${name}.png`, Buffer.from(base64, 'base64'));
  const summary: string[] = [`# Live probes ${RUN}`, '', `Atlas: ${ATLAS_FOLDER}/atlas.png (the full atlas is what the enhancer gets); base image of the reference probes: pictures/front.png.`, ''];

  if (PROBE === 'enhance' || PROBE === 'all') {
    summary.push('## Enhancers', '', 'Each description is sent once with the real atlas and once with plain grey. A keyword hit is a word for something the description left out.', '', '| model | description | image | ok | hits | text |', '|---|---|---|---|---|---|');
    for (const enhancer of ENHANCERS) {
      for (const description of DESCRIPTIONS) {
        for (const image of ['atlas', 'grey'] as const) {
          const outcome = await page.evaluate((args) => window.harness.runEnhanceProbe(args), { provider: enhancer.provider, apiKey: keyFor(enhancer.provider), model: enhancer.model, prompt: description.prompt, atlasBase64: image === 'atlas' ? atlasBase64 : pictures.blank });
          const label = `${enhancer.model}-${description.name}-${image}`;
          saveOutcome(`${OUT}/enhance/${label}`, { provider: enhancer.provider, model: enhancer.model, prompt: description.prompt, image: image === 'atlas' ? 'the real atlas' : 'plain grey' }, outcome);
          const text = outcome.text ?? '';
          const hits = Object.entries(description.missing).filter(([, pattern]) => pattern.test(text)).map(([word]) => word).join(', ') || 'none';
          summary.push(`| ${enhancer.model} | ${description.name} | ${image} | ${outcome.ok ? 'yes' : `no: ${outcome.error?.category}`} | ${hits} | ${text.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 400)} |`);
          console.log(`enhance ${label}: ${outcome.ok ? `ok, hits: ${hits}` : `failed ${outcome.error?.category}`}`);
        }
      }
    }
    summary.push('');
  }

  if (PROBE === 'instruction') {
    summary.push('## Enhancer instruction: the app\'s wording against the candidate', '', 'The real atlas every time. "layout" counts words about the sheet (views, angles, sheet, composite, snapshots, panels); "staff" counts mentions of the staff, which the figure has once.', '', '| model | description | instruction | ok | layout | staff | text |', '|---|---|---|---|---|---|---|');
    for (const enhancer of ENHANCERS) {
      for (const description of DESCRIPTIONS) {
        for (const wording of ['current', 'candidate'] as const) {
          const outcome = await page.evaluate((args) => window.harness.runEnhanceProbe(args), { provider: enhancer.provider, apiKey: keyFor(enhancer.provider), model: enhancer.model, prompt: description.prompt, atlasBase64, ...(wording === 'candidate' ? { instruction: CANDIDATE_INSTRUCTION } : {}) });
          const label = `${enhancer.model}-${description.name}-${wording}`;
          saveOutcome(`${OUT}/enhance-instruction/${label}`, { provider: enhancer.provider, model: enhancer.model, prompt: description.prompt, instruction: wording === 'candidate' ? CANDIDATE_INSTRUCTION : 'the app\'s own' }, outcome);
          const text = outcome.text ?? '';
          const layout = text.match(LAYOUT_WORDS)?.length ?? 0;
          const staff = text.match(/\bstaff(s|ves)?\b/gi)?.length ?? 0;
          summary.push(`| ${enhancer.model} | ${description.name} | ${wording} | ${outcome.ok ? 'yes' : `no: ${outcome.error?.category}`} | ${layout} | ${staff} | ${text.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 600)} |`);
          console.log(`instruction ${label}: ${outcome.ok ? `layout ${layout}, staff ${staff}` : `failed ${outcome.error?.category}`}`);
        }
      }
    }
    summary.push('');
  }

  if (PROBE === 'thinking') {
    // The candidate wording throughout; the earlier "candidate" rows of the instruction probe (provider default thinking) are the comparison.
    const settings = [
      { provider: 'openai' as const, model: 'gpt-6-luna', label: 'effort-low', extras: { reasoning: { effort: 'low' } } },
      { provider: 'openai' as const, model: 'gpt-6-luna', label: 'effort-none', extras: { reasoning: { effort: 'none' } } }, // 'minimal' is refused by gpt-6-luna (400: it takes none, low, medium, high, xhigh, max)
      { provider: 'gemini' as const, model: 'gemini-3.8-flash', label: 'thinking-low', extras: { generation_config: { thinking_level: 'low' } } }, // 'minimal' is refused by gemini-3.8-flash (400)
      { provider: 'openai' as const, model: 'gpt-6-astra', label: 'effort-none', extras: { reasoning: { effort: 'none' } } },
      { provider: 'openai' as const, model: 'gpt-5.6-luna', label: 'effort-none', extras: { reasoning: { effort: 'none' } } },
      { provider: 'gemini' as const, model: 'gemini-3.5-flash-lite', label: 'thinking-low', extras: { generation_config: { thinking_level: 'low' } } },
    ];
    summary.push('## Enhancer thinking level (candidate wording, real atlas)', '', '| model | setting | description | ok | ms | out tokens | thinking tokens | layout | staff | text |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const setting of settings) {
      for (const description of DESCRIPTIONS) {
        const outcome = await page.evaluate((args) => window.harness.runEnhanceProbe(args), { provider: setting.provider, apiKey: keyFor(setting.provider), model: setting.model, prompt: description.prompt, atlasBase64, instruction: CANDIDATE_INSTRUCTION, bodyExtras: setting.extras });
        const label = `${setting.model}-${setting.label}-${description.name}`;
        saveOutcome(`${OUT}/enhance-thinking/${label}`, { provider: setting.provider, model: setting.model, prompt: description.prompt, instruction: 'candidate', bodyExtras: setting.extras }, outcome);
        const text = outcome.text ?? '';
        const usage = (JSON.parse(outcome.http[0]?.rawBody || '{}') as { usage?: Record<string, unknown> }).usage ?? {};
        const outTokens = (usage['output_tokens'] ?? usage['total_output_tokens'] ?? '?') as number | string;
        const thinkTokens = ((usage['output_tokens_details'] as { reasoning_tokens?: number } | undefined)?.reasoning_tokens ?? usage['total_thought_tokens'] ?? '?') as number | string;
        const layout = text.match(LAYOUT_WORDS)?.length ?? 0;
        const staff = text.match(/\bstaff(s|ves)?\b/gi)?.length ?? 0;
        summary.push(`| ${setting.model} | ${setting.label} | ${description.name} | ${outcome.ok ? 'yes' : `no: ${outcome.error?.category}: ${outcome.error?.message.slice(0, 120)}`} | ${outcome.http[0]?.elapsedMs ?? '?'} | ${outTokens} | ${thinkTokens} | ${layout} | ${staff} | ${text.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 500)} |`);
        console.log(`thinking ${label}: ${outcome.ok ? `${outcome.http[0]?.elapsedMs}ms out ${outTokens} think ${thinkTokens}` : `failed ${outcome.error?.category}`}`);
      }
    }
    summary.push('');
  }

  if (PROBE === 'refs' || PROBE === 'all') {
    summary.push('## Reference images', '', '| call | provider | ok | file |', '|---|---|---|---|');
    const calls = [
      { label: 'openai-one-reference', provider: 'openai' as const, model: 'gpt-image-2.5-sunburst', quality: 'low', prompt: REFERENCE_PROMPT, images: [pictures.front, pictures.checker] },
      { label: 'openai-control-no-reference', provider: 'openai' as const, model: 'gpt-image-2.5-sunburst', quality: 'low', prompt: CONTROL_PROMPT, images: [pictures.front] },
      { label: 'openai-two-references', provider: 'openai' as const, model: 'gpt-image-2.5-sunburst', quality: 'low', prompt: TWO_REFERENCES_PROMPT, images: [pictures.front, pictures.checker, pictures.dots] },
      ...(WITH_GEMINI_IMAGE ? [{ label: 'gemini-two-references', provider: 'gemini' as const, model: 'gemini-3.1-flash-image', quality: 'minimal', prompt: TWO_REFERENCES_PROMPT, images: [pictures.front, pictures.checker, pictures.dots] }] : []),
    ];
    for (const call of calls) {
      const outcome = await page.evaluate((args) => window.harness.runImageProbe(args), { provider: call.provider, apiKey: keyFor(call.provider), model: call.model, prompt: call.prompt, images: call.images, resolutionKey: '1K' as const, sizePx: 1024, quality: call.quality });
      saveOutcome(`${OUT}/refs/${call.label}`, { provider: call.provider, model: call.model, quality: call.quality, prompt: call.prompt, images: call.images.map((image) => Object.entries(pictures).find(([, value]) => value === image)?.[0]) }, outcome);
      summary.push(`| ${call.label} | ${call.provider} | ${outcome.ok ? 'yes' : `no: ${outcome.error?.category}: ${outcome.error?.message}`} | refs/${call.label}/image.* |`);
      console.log(`refs ${call.label}: ${outcome.ok ? 'ok' : `failed ${outcome.error?.category}`}`);
    }
  }

  writeFileSync(`${OUT}/summary.md`, summary.join('\n'));
  expect(summary.length).toBeGreaterThan(4);
});

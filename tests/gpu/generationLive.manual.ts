import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { test } from '@playwright/test';

// Manual live generation experiments (GEN-1 to GEN-4, research/generation-experiments/plan.md): whole runs of the material app's presets and Custom layouts
// through its own plan inspection, jobs, run, adapters and masks steps. It spends money (the keys come from OPEN_AI_KEY / OPENAI_API_KEY and GEMINI_API_KEY and are
// never printed or written). By default it only DRY-RUNS: plan, layout, canvas and cost estimate, no call. Set GEN_LIVE=1 to make the calls.
//   GEN_SCENARIOS=A,B,C1,C2,E1,E2,E3,E4,F1,F2,F3,F4   (default: all, as a dry run)   GEN_BUDGET_USD=0.50 (this invocation's limit)   GEN_RUN=<folder name>   GEN_QUALITY=low|medium (F scenarios)
// Run: npx playwright test -c playwright.manual.config.ts generationLive
type Key = '1K' | '2K';
type Settings = { provider: 'openai' | 'gemini'; modelId: string; resolutionKey: Key; quality: string | null };
type Map3 = 'albedo' | 'normal' | 'height';
interface Scenario {
  title: string;
  images: Array<{ maps: Map3[]; settings: Settings }>;
  decomposition: Settings | null;
  leadFrom?: string; // another scenario whose albedo tile becomes the lead (Image 1 is then not called)
  existingFrom?: string; // another scenario whose albedo tile is the project's existing Albedo: the plan holds no Albedo and every image starts at once (generation R6, R7)
}

const QUALITY = process.env['GEN_QUALITY'] ?? 'low';
const gpt = (resolutionKey: Key, quality: string): Settings => ({ provider: 'openai', modelId: 'gpt-image-2.5-sunburst', resolutionKey, quality });
const gemini = (resolutionKey: Key): Settings => ({ provider: 'gemini', modelId: 'gemini-nano-banana-2.1', resolutionKey, quality: 'minimal' });
const one = (settings: Settings[]): Scenario['images'] => settings.map((s, i) => ({ maps: [(['albedo', 'normal', 'height'] as const)[i]!], settings: s }));

const SCENARIOS: Record<string, Scenario> = {
  A: { title: 'preset 2 (GPT only, 2.5 Sunburst medium, one map per image, decomposition)', images: one([gpt('1K', 'medium'), gpt('1K', 'medium'), gpt('1K', 'medium')]), decomposition: gpt('1K', 'medium') },
  B: { title: 'preset 3 (Gemini minimal albedo, GPT 2.5 Sunburst medium for the rest, decomposition)', images: one([gemini('1K'), gpt('1K', 'medium'), gpt('1K', 'medium')]), decomposition: gpt('1K', 'medium') },
  C1: { title: 'Custom: Albedo + Normal packed on Image 1, Height on Image 2', images: [{ maps: ['albedo', 'normal'], settings: gpt('1K', 'medium') }, { maps: ['height'], settings: gpt('1K', 'medium') }], decomposition: null },
  C2: { title: 'Custom: Albedo + Normal + Height packed on one image', images: [{ maps: ['albedo', 'normal', 'height'], settings: gpt('1K', 'medium') }], decomposition: null },
  E1: { title: 'repeat of A without the decomposition', images: one([gpt('1K', 'medium'), gpt('1K', 'medium'), gpt('1K', 'medium')]), decomposition: null },
  E2: { title: 'Custom: three maps packed at 2K', images: [{ maps: ['albedo', 'normal', 'height'], settings: gpt('2K', 'medium') }], decomposition: null },
  E3: { title: 'Custom: Albedo + Normal packed on Gemini (minimal, 1K)', images: [{ maps: ['albedo', 'normal'], settings: gemini('1K') }], decomposition: null },
  E4: { title: 'Normal and Height at high quality, lead albedo from A', images: one([gpt('1K', 'medium'), gpt('1K', 'high'), gpt('1K', 'high')]), decomposition: null, leadFrom: 'A' },
  // Existing-Albedo scenarios (generation R6, R7): one image each, at GEN_QUALITY (low or medium). F2 and F4 take F1's albedo as the project's Albedo, so F1 runs first in the same GEN_RUN.
  F1: { title: 'single map, no existing Albedo: Albedo alone', images: [{ maps: ['albedo'], settings: gpt('1K', QUALITY) }], decomposition: null },
  F2: { title: 'single map, existing Albedo (from F1): Normal alone', images: [{ maps: ['normal'], settings: gpt('1K', QUALITY) }], decomposition: null, existingFrom: 'F1' },
  F3: { title: 'multi map, no existing Albedo: Albedo + Normal + Height packed in one image', images: [{ maps: ['albedo', 'normal', 'height'], settings: gpt('1K', QUALITY) }], decomposition: null },
  F4: { title: 'multi map, existing Albedo (from F1): Normal + Height packed in one image', images: [{ maps: ['normal', 'height'], settings: gpt('1K', QUALITY) }], decomposition: null, existingFrom: 'F1' },
};
const NAMES = (process.env['GEN_SCENARIOS'] ?? Object.keys(SCENARIOS).join(',')).split(',');
const LIVE = process.env['GEN_LIVE'] === '1';
const BUDGET = Number(process.env['GEN_BUDGET_USD'] ?? '0.5');
const RUN = process.env['GEN_RUN'] ?? new Date().toISOString().replace(/[:.]/g, '-');
const ROOT = 'research/generation-experiments';
const DESCRIBE = { provider: 'openai', modelId: 'gpt-6-luna', level: null } as const;
const USER_TEXT = 'weathered mossy cobblestone pavement';
let spentThisInvocation = 0;

test.beforeEach(async ({ page }) => {
  await page.goto('/tests/gpu/harness.html');
  await page.waitForFunction(() => 'harness' in window);
});

for (const name of NAMES) {
  test(`generation live: ${name}`, async ({ page }) => {
    test.setTimeout(900_000);
    const scenario = SCENARIOS[name];
    if (scenario === undefined) throw new Error(`unknown scenario ${name}`);
    const openai = process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY'];
    const geminiKey = process.env['GEMINI_API_KEY'];
    if (!openai) throw new Error('no OpenAI key in the environment');
    if (JSON.stringify(scenario).includes('"gemini"') && !geminiKey) throw new Error('no Gemini key in the environment');
    const folder = `${ROOT}/${RUN}/${name}`;
    let leadAlbedoBase64: string | undefined;
    if (scenario.leadFrom !== undefined) {
      const lead = `${ROOT}/${RUN}/${scenario.leadFrom}/tile-albedo.png`;
      if (LIVE && !existsSync(lead)) throw new Error(`scenario ${name} needs ${scenario.leadFrom} to have run first in this GEN_RUN`);
      leadAlbedoBase64 = existsSync(lead) ? readFileSync(lead).toString('base64') : undefined;
    }
    let existingAlbedoBase64: string | undefined;
    if (scenario.existingFrom !== undefined) {
      const existing = `${ROOT}/${RUN}/${scenario.existingFrom}/tile-albedo.png`;
      if (LIVE && !existsSync(existing)) throw new Error(`scenario ${name} needs ${scenario.existingFrom} to have run first in this GEN_RUN`);
      existingAlbedoBase64 = existsSync(existing) ? readFileSync(existing).toString('base64') : 'dry-run'; // a dry run never reads it
    }
    const remaining = BUDGET - spentThisInvocation;
    const result = await page.evaluate((args) => window.harness.runLiveGeneration(args), {
      keys: { openai, ...(geminiKey ? { gemini: geminiKey } : {}) },
      images: scenario.images,
      decomposition: scenario.decomposition,
      describe: DESCRIBE,
      userText: USER_TEXT,
      size: 1024,
      ...(leadAlbedoBase64 !== undefined ? { leadAlbedoBase64 } : {}),
      ...(existingAlbedoBase64 !== undefined ? { existingAlbedoBase64 } : {}),
      spendCapUsd: remaining,
      dryRun: !LIVE,
    });
    mkdirSync(folder, { recursive: true });
    for (const returned of result.returned) writeFileSync(`${folder}/returned-${returned.jobId}.${returned.mimeType.includes('jpeg') ? 'jpg' : 'png'}`, Buffer.from(returned.base64, 'base64'));
    for (const tile of result.tiles) writeFileSync(`${folder}/tile-${tile.kind}.png`, Buffer.from(tile.base64, 'base64'));
    const summary = { title: scenario.title, live: LIVE, ...result, returned: result.returned.map((r) => ({ jobId: r.jobId, width: r.width, height: r.height, mimeType: r.mimeType })), tiles: result.tiles.map((t) => ({ kind: t.kind, width: t.width, height: t.height })) };
    writeFileSync(`${folder}/summary.json`, JSON.stringify(summary, null, 2));
    if (LIVE && result.status !== 'refused') spentThisInvocation += result.estimatedUsd ?? 0;
  });
}

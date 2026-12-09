// Manual live run (spends money: two image calls and two prompt-enhancer calls at most): runs the app's real `runGenerate` for MiniMax H3 Image
// through OpenRouter, with the real OpenAI prompt enhancer (gpt-6-luna, level none) in front of it. One image at 1K and one at 2K (generate R51).
// The raw answers are written to disk before anything parses them. The atlas is the stored kroot_elder picture; the engine steps are stubbed.
// Bundle and run (keys are read from the environment and never printed):
//   npx esbuild tests/manual/liveMiniMaxFlow.ts --bundle --platform=node --format=esm --loader:.css=empty --loader:.glsl=text --loader:.wasm=empty --loader:.png=empty --loader:.svg=empty --loader:.jpg=empty --outfile=<scratch>/liveMiniMaxFlow.mjs
//   node <scratch>/liveMiniMaxFlow.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolved } from '../keys/fakeResolveKey';
import { runGenerate, type GenerateDeps, type GenerateInputs } from '../../src/app/generateFlow';
import type { EnhancerSnapshot } from '../../src/generation/enhancerSnapshot';
import { fingerprintImage } from '../../src/generation/fingerprintImage';
import { createImageGenerator, createPromptEnhancer } from '../../src/generation/providers/createProviders';
import type { GeneratedImage } from '../../src/generation/providers/ImageGenerator';
import type { Provider } from '../../src/generation/providers/providerTypes';

const OUT_FOLDER = 'docs/live/minimax-h3-image-2026-12-07';
const ATLAS_PATH = 'docs/live/kroot_elder_1model-1024-gain0.5/atlas.png';
const MODEL_ID = 'minimax/minimax-h3-image';
const PROMPT = 'weathered bone and rusted iron armour';

const openAiKey = process.env['OPEN_AI_KEY'] ?? process.env['OPENAI_API_KEY'];
const openRouterKey = process.env['OR_API_KEY'];
if (!openAiKey || !openRouterKey) throw new Error('OPEN_AI_KEY (or OPENAI_API_KEY) and OR_API_KEY must both be set');
const KEYS: Record<'openai' | 'openrouter', string> = { openai: openAiKey, openrouter: openRouterKey };

// The label of the run in progress: every call's raw answer is written under it, before the app reads it.
let currentRun = '';
let enhancerCalls = 0;
const recordingFetch: typeof fetch = async (url, init) => {
  const host = new URL(String(url)).host;
  if (host === 'api.openai.com') enhancerCalls += 1;
  const response = await fetch(url, init);
  if (currentRun !== '') writeFileSync(`${OUT_FOLDER}/${currentRun}/http-${host}.txt`, `${response.status}\n${await response.clone().text()}`);
  return response;
};

const atlas = new Blob([readFileSync(ATLAS_PATH)], { type: 'image/png' });
const captured = { png: atlas, atlas: { sizePx: 1024, cameraIds: ['c0'], squarePx: [300], layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] }, cameras: [] };

let returned: GeneratedImage | undefined;
// Read through a function so TypeScript does not narrow the value to the assignment made just before the run.
const takeReturned = (): GeneratedImage | undefined => returned;
function makeDeps(snapshotOut: (snapshot: EnhancerSnapshot) => void, answers: string[]): GenerateDeps {
  const deps = {
    renderer: {},
    model: {},
    engine: {
      chooseCameras: () => ({ ok: true, value: { selection: {}, cameras: [], curve: [], diagnostics: {} } }),
      captureAtlas: async () => ({ ok: true, value: captured }),
      validateReturned: async () => ({ ok: true, value: {} }), // the stored picture is accepted; the size is read from the file by this script
    },
    createImageGenerator: (provider: Provider) => createImageGenerator(provider, recordingFetch),
    createPromptEnhancer: (provider: Provider) => createPromptEnhancer(provider, recordingFetch),
    keys: { ensureUnlocked: async () => ({ ok: true, value: undefined }), resolveKey: async (provider: 'openai' | 'openrouter') => resolved(KEYS[provider]) },
    store: {},
    snapshotLook: () => ({}),
    decodeImage: async () => ({}),
    scaleImage: async (image: Blob) => ({ ok: true, value: image }), // the stored atlas is already 1024 px
    fingerprintImage,
    report: () => undefined,
    onEnhancedPrompt: (text: string) => answers.push(text),
    onEnhancerSnapshot: snapshotOut,
    onAtlasCaptured: () => undefined,
    onImageReturned: (image: GeneratedImage) => {
      returned = image;
    },
    signal: AbortSignal.timeout(600_000),
    newId: () => 'live',
    now: () => new Date(),
  };
  return deps as unknown as GenerateDeps;
}

const inputs = (resolutionKey: '1K' | '2K', sizePx: number, snapshot?: EnhancerSnapshot): GenerateInputs => ({
  projectId: 'live',
  prompt: PROMPT,
  channel: 'albedo',
  references: [],
  provider: 'openrouter',
  modelId: MODEL_ID,
  resolutionKey,
  sizePx,
  atlasSizePx: 1024,
  atlasRender: 'grey',
  tileBorder: true,
  quality: null,
  enhancer: { provider: 'openai', modelId: 'gpt-6-luna' },
  enhancerLevel: 'none',
  enhancerImageMaxPx: 1024,
  referenceImageMaxPx: null,
  ...(snapshot === undefined ? {} : { enhancerSnapshot: snapshot }),
} as GenerateInputs);

// Run 1 at 1K asks the enhancer; run 2 at 2K reuses its answer (same atlas, same enhancer inputs), so only two image calls are paid.
// The argument picks one run ("1K" or "2K"); with none, both run. Each run's summary is written even when the flow stops after the image.
const requested = process.argv[2];
const runs: [string, '1K' | '2K', number][] = [['1K', '1K', 1024], ['2K', '2K', 2048]].filter(([label]) => requested === undefined || requested === label) as [string, '1K' | '2K', number][];
for (const [label, resolutionKey, sizePx] of runs) {
  mkdirSync(`${OUT_FOLDER}/${label}`, { recursive: true });
  currentRun = label;
  returned = undefined;
  const answers: string[] = [];
  const startedAt = Date.now();
  const summary: Record<string, unknown> = { label, model: MODEL_ID, resolutionKey, sizePx };
  try {
    const outcome = await runGenerate(inputs(resolutionKey, sizePx), makeDeps(() => undefined, answers));
    summary['ok'] = outcome.ok;
    if (!outcome.ok) {
      summary['step'] = outcome.step;
      summary['error'] = outcome.error;
    }
  } catch (caught) {
    summary['thrown'] = String(caught);
  }
  summary['elapsedMs'] = Date.now() - startedAt;
  summary['enhancerCalls'] = enhancerCalls;
  summary['enhancedPrompt'] = answers[0] ?? null;
  const image = takeReturned();
  if (image !== undefined) {
    const extension = image.mimeType === 'image/jpeg' ? 'jpg' : image.mimeType === 'image/webp' ? 'webp' : 'png';
    writeFileSync(`${OUT_FOLDER}/${label}/image.${extension}`, Buffer.from(await image.blob.arrayBuffer()));
    summary['mimeType'] = image.mimeType;
    summary['costUsd'] = image.costUsd ?? null;
  }
  writeFileSync(`${OUT_FOLDER}/${label}/summary.json`, JSON.stringify(summary, null, 2));
  console.log(`${label}: image ${image === undefined ? 'not returned' : 'returned'}; cost ${image?.costUsd ?? 'n/a'}; summary written`);
}

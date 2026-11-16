// Manual live run (one prompt-enhancer call, no image call): checks that a second Generate with the same enhancer inputs reuses the first one's enhanced prompt (generate R41).
// Runs the real `runGenerate` twice with a stored atlas picture, the real OpenAI enhancer and an image model that always fails, so nothing is spent on images.
// Bundle and run (key is read from the environment and never printed):
//   npx esbuild tests/manual/liveEnhanceReuse.ts --bundle --platform=node --format=esm --loader:.css=empty --loader:.glsl=text --loader:.wasm=empty --loader:.png=empty --loader:.svg=empty --loader:.jpg=empty --outfile=<scratch>/liveEnhanceReuse.mjs
//   node <scratch>/liveEnhanceReuse.mjs [atlasPng] [enhancerModelId]
// Defaults: the atlas of research/live/kroot_elder_1model-1024-gap1 and gpt-6-luna (level none, as the model table says).
import { readFileSync } from 'node:fs';
import { resolved } from '../keys/fakeResolveKey';
import { runGenerate, type GenerateDeps, type GenerateInputs } from '../../src/app/generateFlow';
import type { EnhancerSnapshot } from '../../src/generation/enhancerSnapshot';
import { fingerprintImage } from '../../src/generation/fingerprintImage';
import { createPromptEnhancer } from '../../src/generation/providers/createProviders';

const [atlasPath = 'research/live/kroot_elder_1model-1024-gap1/atlas.png', enhancerModel = 'gpt-6-luna'] = process.argv.slice(2);
const apiKey = ['OPEN_AI_KEY', 'OPENAI_API_KEY'].map((name) => process.env[name]).find((value) => value);
if (!apiKey) throw new Error('neither OPEN_AI_KEY nor OPENAI_API_KEY is set');

let enhancerRequests = 0;
const countingFetch: typeof fetch = async (url, init) => {
  enhancerRequests += 1;
  return fetch(url, init);
};

const atlas = new Blob([readFileSync(atlasPath)], { type: 'image/png' });
const captured = { png: atlas, atlas: { sizePx: 1024, cameraIds: ['c0'], squarePx: [300], layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] }, cameras: [] };

function makeDeps(onSnapshot: (snapshot: EnhancerSnapshot) => void, answers: string[]): GenerateDeps {
  const deps = {
    renderer: {},
    model: {},
    engine: {
      chooseCameras: () => ({ ok: true, value: { selection: {}, cameras: [], curve: [], diagnostics: {} } }),
      captureAtlas: async () => ({ ok: true, value: captured }),
    },
    createImageGenerator: () => ({ generate: async () => ({ ok: false, error: { category: 'server', retryable: true, message: 'stub image model' } }) }),
    createPromptEnhancer: (provider: 'gemini' | 'openai') => (provider === 'openai' ? createPromptEnhancer('openai', countingFetch) : (() => { throw new Error('only OpenAI is wired here'); })()),
    keys: { ensureUnlocked: async () => ({ ok: true, value: undefined }), resolveKey: async () => resolved(apiKey) },
    store: {},
    snapshotLook: () => ({}),
    decodeImage: async () => ({}),
    scaleImage: async (image: Blob) => ({ ok: true, value: image }), // the stored atlas is already small
    fingerprintImage,
    report: () => undefined,
    onEnhancedPrompt: (text: string) => answers.push(text),
    onEnhancerSnapshot: onSnapshot,
    onAtlasCaptured: () => undefined,
    onImageReturned: () => undefined,
    signal: AbortSignal.timeout(300_000),
    newId: () => 'live',
    now: () => new Date(),
  };
  return deps as unknown as GenerateDeps;
}

const inputs = (patch: Partial<GenerateInputs>): GenerateInputs => ({
  projectId: 'live',
  prompt: 'weathered bone and rusted iron armour',
  channel: 'albedo',
  references: [],
  provider: 'gemini',
  modelId: 'gemini-nano-banana-2.1',
  resolutionKey: '1K',
  sizePx: 1024,
  atlasSizePx: 1024,
  atlasRender: 'grey',
  tileBorder: true,
  quality: 'minimal',
  enhancer: { provider: 'openai', modelId: enhancerModel },
  enhancerLevel: enhancerModel === 'gpt-6-luna' ? 'none' : null,
  enhancerImageMaxPx: 1024,
  referenceImageMaxPx: null,
  ...patch,
});

let snapshot: EnhancerSnapshot | undefined;
const firstAnswers: string[] = [];
const first = await runGenerate(inputs({}), makeDeps((made) => (snapshot = made), firstAnswers));
const afterFirst = enhancerRequests;
console.log(`run 1: ${first.ok ? 'ok' : `stopped at ${first.step} (${first.error.message})`}; enhancer requests so far: ${afterFirst}`);
if (afterFirst !== 1 || snapshot === undefined) throw new Error('run 1 should have called the enhancer once and reported a snapshot');
console.log(`enhanced prompt (${snapshot.enhancedPrompt.length} chars): ${snapshot.enhancedPrompt}`);

const secondAnswers: string[] = [];
const second = await runGenerate(inputs({ modelId: 'gemini-3-pro-image', quality: 'high', enhancerSnapshot: snapshot }),makeDeps(() => { throw new Error('run 2 must not report a new snapshot'); }, secondAnswers));
console.log(`run 2: ${second.ok ? 'ok' : `stopped at ${second.step}`}; enhancer requests so far: ${enhancerRequests}`);
if (enhancerRequests !== 1) throw new Error('run 2 called the enhancer again');
if (secondAnswers[0] !== snapshot.enhancedPrompt) throw new Error('run 2 did not use the first run\'s enhanced prompt');
console.log('PASS: one enhancer request, the second run reused its answer');

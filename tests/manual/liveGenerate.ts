// Manual live run (spends money): sends an exported atlas and a prompt to one image model and keeps everything it gets back.
// The raw HTTP answer is written to disk before anything parses it, so a parse failure never loses a paid image.
// Bundle and run (key is read from the environment and never printed):
//   npx esbuild tests/manual/liveGenerate.ts --bundle --platform=node --format=esm --outfile=<scratch>/liveGenerate.mjs
//   node <scratch>/liveGenerate.mjs <atlasFolder> <provider> <modelId> <resolutionKey> <sizePx> <quality|none> [runName]
// <atlasFolder> holds atlas.png and prompt.txt (made by tests/gpu/exportAtlas.manual.ts); the run goes to <atlasFolder>/runs/<runName>/.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createImageGenerator } from '../../src/generation/providers/createProviders';
import type { Provider } from '../../src/generation/providers/providerTypes';
import type { ResolutionKey } from '../../src/generation/catalog/modelTypes';

const [folder, provider, modelId, resolutionKey, sizePx, quality, runNameArg] = process.argv.slice(2);
if (!folder || !provider || !modelId || !resolutionKey || !sizePx || !quality) throw new Error('usage: liveGenerate <atlasFolder> <provider> <modelId> <resolutionKey> <sizePx> <quality|none> [runName]');

const KEY_VARIABLES: Record<string, string[]> = { gemini: ['GEMINI_API_KEY'], openai: ['OPEN_AI_KEY', 'OPENAI_API_KEY'], openrouter: ['OR_API_KEY'] };
const apiKey = (KEY_VARIABLES[provider] ?? []).map((name) => process.env[name]).find((value) => value);
if (!apiKey) throw new Error(`none of ${(KEY_VARIABLES[provider] ?? []).join(', ')} is set`);

const runName = runNameArg ?? `${provider}-${modelId}-${quality}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
const outFolder = `${folder}/runs/${runName}`;
mkdirSync(outFolder, { recursive: true });

const rawFetch: typeof fetch = async (url, init) => {
  const startedAt = Date.now();
  const response = await fetch(url, init);
  const text = await response.clone().text();
  writeFileSync(`${outFolder}/raw-response.json`, text);
  writeFileSync(`${outFolder}/http.json`, JSON.stringify({ status: response.status, contentType: response.headers.get('content-type'), bytes: text.length, elapsedMs: Date.now() - startedAt }, null, 2));
  return response;
};

const atlas = new Blob([readFileSync(`${folder}/atlas.png`)], { type: 'image/png' });
const prompt = readFileSync(`${folder}/prompt.txt`, 'utf8').trim();
const request = { model: modelId, prompt, images: [atlas], references: [], resolutionKey: resolutionKey as ResolutionKey, sizePx: Number(sizePx), quality: quality === 'none' ? null : quality };
writeFileSync(`${outFolder}/request.json`, JSON.stringify({ provider, ...request, images: ['atlas.png'], references: [], enhancer: 'skipped: the prompt is sent as written' }, null, 2));

const result = await createImageGenerator(provider as Provider, rawFetch).generate(request, { apiKey, signal: AbortSignal.timeout(300_000) });
if (result.ok) {
  const extension = result.value.mimeType === 'image/jpeg' ? 'jpg' : result.value.mimeType === 'image/webp' ? 'webp' : 'png';
  writeFileSync(`${outFolder}/image.${extension}`, Buffer.from(await result.value.blob.arrayBuffer()));
  console.log(`ok ${outFolder}/image.${extension} (${result.value.mimeType}, ${result.value.blob.size} bytes)${result.value.costUsd === undefined ? '' : `, cost $${result.value.costUsd}`}`);
} else {
  writeFileSync(`${outFolder}/error.json`, JSON.stringify(result.error, null, 2));
  console.log(`failed ${result.error.category}: ${result.error.message}`);
}

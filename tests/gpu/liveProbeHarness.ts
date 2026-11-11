import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import type { ResolutionKey } from '../../src/generation/catalog/modelTypes';
import { buildEnhancerText } from '../../src/generation/prompts/buildEnhancerText';
import { ENHANCER_INSTRUCTION } from '../../src/generation/prompts/framePrompt';
import { recipeForChannel } from '../../src/generation/prompts/mapRecipes';
import type { Provider } from '../../src/generation/providers/providerTypes';

// Manual live probes (they spend money), run through the app's own browser adapters and the browser's fetch, so a probe also proves the
// real browser POST and CORS path. The raw answers are returned with the result; tests/gpu/liveProbes.manual.ts writes them to disk.
const CALL_TIMEOUT_MS = 300_000;
const PICTURE_PX = 1024;
const PNG = 'image/png';

export interface ProbeHttpRecord {
  host: string;
  path: string;
  status: number;
  contentType: string | null;
  elapsedMs: number;
  rawBody: string;
}

export interface ProbeOutcome {
  ok: boolean;
  text?: string;
  imageBase64?: string;
  mimeType?: string;
  error?: { category: string; message: string };
  http: ProbeHttpRecord[];
}

export interface ProbePictures {
  front: string;
  checker: string;
  dots: string;
  blank: string;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

function base64ToBlob(base64: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: PNG });
}

function newCanvas(): { canvas: OffscreenCanvas; context: OffscreenCanvasRenderingContext2D } {
  const canvas = new OffscreenCanvas(PICTURE_PX, PICTURE_PX);
  return { canvas, context: canvas.getContext('2d')! };
}

const toBase64 = async (canvas: OffscreenCanvas): Promise<string> => blobToBase64(await canvas.convertToBlob({ type: PNG }));

// The probe pictures, all PICTURE_PX square: the front snapshot (the atlas's first tile centred on grey), two patterns nobody could guess
// from the word "texture" (magenta/cyan diagonal checks with a yellow dot in the top left; orange with a grid of navy dots), and plain grey.
export async function makeProbePictures(atlasBase64: string, frontCrop: { x: number; y: number; w: number; h: number }): Promise<ProbePictures> {
  const atlas = await createImageBitmap(base64ToBlob(atlasBase64));
  const front = newCanvas();
  front.context.fillStyle = '#808080';
  front.context.fillRect(0, 0, PICTURE_PX, PICTURE_PX);
  const sx = frontCrop.x * atlas.width;
  const sy = frontCrop.y * atlas.height;
  const sw = frontCrop.w * atlas.width;
  const sh = frontCrop.h * atlas.height;
  const scale = (0.9 * PICTURE_PX) / Math.max(sw, sh);
  front.context.drawImage(atlas, sx, sy, sw, sh, (PICTURE_PX - sw * scale) / 2, (PICTURE_PX - sh * scale) / 2, sw * scale, sh * scale);
  atlas.close();

  const checker = newCanvas();
  const cell = 128;
  for (let row = 0; row < PICTURE_PX / cell; row += 1) {
    for (let column = 0; column < PICTURE_PX / cell; column += 1) {
      checker.context.fillStyle = (row + column) % 2 === 0 ? '#ff00ff' : '#00e5ff';
      checker.context.fillRect(column * cell, row * cell, cell, cell);
    }
  }
  checker.context.fillStyle = '#ffee00';
  checker.context.beginPath();
  checker.context.arc(64, 64, 40, 0, Math.PI * 2);
  checker.context.fill();

  const dots = newCanvas();
  dots.context.fillStyle = '#ff8a00';
  dots.context.fillRect(0, 0, PICTURE_PX, PICTURE_PX);
  dots.context.fillStyle = '#10206b';
  for (let y = 64; y < PICTURE_PX; y += 128) {
    for (let x = 64; x < PICTURE_PX; x += 128) {
      dots.context.beginPath();
      dots.context.arc(x, y, 30, 0, Math.PI * 2);
      dots.context.fill();
    }
  }

  const blank = newCanvas();
  blank.context.fillStyle = '#808080';
  blank.context.fillRect(0, 0, PICTURE_PX, PICTURE_PX);
  return { front: await toBase64(front.canvas), checker: await toBase64(checker.canvas), dots: await toBase64(dots.canvas), blank: await toBase64(blank.canvas) };
}

// Runs `call` with window.fetch swapped for one that keeps each raw answer, so the adapter's parsing never loses a paid result.
// `rewriteBody` lets a probe try other wording in the request the real adapter built (a JSON string body).
async function withRecordedFetch<T>(call: () => Promise<T>, rewriteBody?: (body: string) => string): Promise<{ value: T; http: ProbeHttpRecord[] }> {
  const original = window.fetch;
  const http: ProbeHttpRecord[] = [];
  window.fetch = async (input, init) => {
    const startedAt = Date.now();
    const sent = rewriteBody !== undefined && typeof init?.body === 'string' ? { ...init, body: rewriteBody(init.body) } : init;
    const response = await original(input, sent);
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    http.push({ host: url.host, path: url.pathname, status: response.status, contentType: response.headers.get('content-type'), elapsedMs: Date.now() - startedAt, rawBody: await response.clone().text() });
    return response;
  };
  try {
    return { value: await call(), http };
  } finally {
    window.fetch = original;
  }
}

// `instruction` replaces the app's enhancer instruction in the request, to try other wording; without it the app's own is sent.
// `bodyExtras` are top-level fields added to the request body (for example a reasoning effort or a thinking level).
export async function runEnhanceProbe(args: { provider: Provider; apiKey: string; model: string; prompt: string; atlasBase64: string; instruction?: string; bodyExtras?: Record<string, unknown> }): Promise<ProbeOutcome> {
  const escape = (text: string): string => JSON.stringify(text).slice(1, -1);
  const reworded = (body: string): string => (args.instruction === undefined ? body : body.replace(escape(ENHANCER_INSTRUCTION), escape(args.instruction)));
  const withExtras = (body: string): string => (args.bodyExtras === undefined ? body : JSON.stringify({ ...(JSON.parse(body) as Record<string, unknown>), ...args.bodyExtras }));
  const rewrite = args.instruction === undefined && args.bodyExtras === undefined ? undefined : (body: string): string => withExtras(reworded(body));
  // The adapter is made inside the recorder: it may bind window.fetch when it is created.
  const { value, http } = await withRecordedFetch(() => createBrowserBackends().createPromptEnhancer(args.provider).enhance({ model: args.model, prompt: buildEnhancerText(recipeForChannel('albedo'), args.prompt), image: base64ToBlob(args.atlasBase64), level: null }, { apiKey: args.apiKey, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) }), rewrite);
  return value.ok ? { ok: true, text: value.value, http } : { ok: false, error: { category: value.error.category, message: value.error.message }, http };
}

// `images[0]` is the base (what the app sends as the atlas); the rest go as references, in order.
export async function runImageProbe(args: { provider: Provider; apiKey: string; model: string; prompt: string; images: string[]; resolutionKey: ResolutionKey; sizePx: number; quality: string | null }): Promise<ProbeOutcome> {
  const [atlas, ...references] = args.images.map(base64ToBlob);
  const { value, http } = await withRecordedFetch(() => createBrowserBackends().createImageGenerator(args.provider).generate({ model: args.model, prompt: args.prompt, images: [atlas!], references, resolutionKey: args.resolutionKey, sizePx: args.sizePx, quality: args.quality }, { apiKey: args.apiKey, signal: AbortSignal.timeout(CALL_TIMEOUT_MS) }));
  return value.ok ? { ok: true, imageBase64: await blobToBase64(value.value.blob), mimeType: value.value.mimeType, http } : { ok: false, error: { category: value.error.category, message: value.error.message }, http };
}

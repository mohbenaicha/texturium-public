import { createBrowserBackends } from '../../src/shell/backends/createBrowserBackends';
import { KNOWN_MODELS, listCanvases } from '../../src/generation';

export interface HeightLiveResult {
  ok: boolean;
  errorMessage?: string;
  returnedBase64: string;
  returnedMime: string;
  returnedSize: { width: number; height: number };
  millis: number;
}

const toBase64 = async (blob: Blob): Promise<string> => {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
};

// Proof of concept: ask an image model for a greyscale HEIGHT map of an (upright) albedo sheet instead of a normal map. One provider call through the app's own adapter; the key is handed in
// by the test from the environment and held only by this page. The prompt is passed in so the test (not this harness) owns the wording.
export async function runLiveHeight(args: { apiKey: string; albedoBase64: string; quality: string; provider: 'openai' | 'gemini'; modelId: string; prompt: string }): Promise<HeightLiveResult> {
  const started = performance.now();
  const empty: HeightLiveResult = { ok: false, returnedBase64: '', returnedMime: '', returnedSize: { width: 0, height: 0 }, millis: 0 };
  try {
    const albedo = new Blob([Uint8Array.from(atob(args.albedoBase64), (character) => character.charCodeAt(0))], { type: 'image/png' });
    const known = KNOWN_MODELS.find((entry) => entry.provider === args.provider && entry.id === args.modelId);
    const canvas = known?.canvases === undefined ? undefined : listCanvases(known.canvases, '1K').find((shape) => shape.width === shape.height);
    if (canvas === undefined) return { ...empty, errorMessage: 'no square canvas for this model' };
    const answer = await createBrowserBackends().createImageGenerator(args.provider).generate(
      { model: args.modelId, prompt: args.prompt, images: [albedo], references: [], resolutionKey: '1K', sizePx: 1024, canvas, quality: args.quality },
      { apiKey: args.apiKey, signal: AbortSignal.timeout(300_000) },
    );
    const millis = Math.round(performance.now() - started);
    if (!answer.ok) return { ...empty, millis, errorMessage: answer.error.message };
    const bitmap = await createImageBitmap(answer.value.blob);
    const returnedSize = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return { ok: true, returnedBase64: await toBase64(answer.value.blob), returnedMime: answer.value.blob.type, returnedSize, millis };
  } catch (error) {
    return { ...empty, errorMessage: String(error) };
  }
}

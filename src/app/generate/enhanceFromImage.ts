import { buildEnhancerKey, isSameEnhancerKey } from '../../generation';
import type { AtlasRender, EnhancerChoice, EnhancerScope, EnhancerSnapshot, PromptEnhancer, RecipeChannel, Result, RunError } from '../../generation';
import type { Provider, ProviderKeySource } from '../../keys';
import { logGenerateText } from '../logGenerateText';
import { runErrorFromKey, runErrorFromProvider, runErrorKeyMissing } from '../generateRunErrors';

export interface EnhanceRequest {
  enhancer: EnhancerChoice;
  enhancerLevel: string | null;
  channel: RecipeChannel;
  prompt: string;
  atlasRender: AtlasRender;
  tileBorder: boolean;
  atlasSizePx: number; // the side of the picture the enhancer is shown (the standard atlas, or the custom overview)
  scope?: EnhancerScope; // 'object' for the custom overview (custom R15)
  overviewCameras?: number[]; // the assigned core cameras the overview shows; part of the reuse key (custom R15)
  enhancerImageMaxPx: number;
  enhancerSnapshot?: EnhancerSnapshot;
}

export interface EnhanceDeps {
  keys: Pick<ProviderKeySource, 'resolveKey'>;
  createPromptEnhancer: (provider: Provider) => PromptEnhancer;
  scaleImage: (image: Blob, maxPx: number) => Promise<Result<Blob, string>>;
  fingerprintImage: (image: Blob) => Promise<string>;
  signal: AbortSignal;
  onEnhancedPrompt: (text: string) => void;
  onEnhancerSnapshot: (snapshot: EnhancerSnapshot) => void;
}

// Generate R30-R35, R41: the enhancer's description of the object, asked about `image` (scaled for it), or the last answer when this
// run would ask the same of the enhancer about the same picture. Reports the text and, after a call, the snapshot to keep.
export async function enhanceFromImage(image: Blob, request: EnhanceRequest, deps: EnhanceDeps): Promise<Result<string, RunError>> {
  const resolved = await deps.keys.resolveKey(request.enhancer.provider, deps.signal);
  if (!resolved.ok) return { ok: false, error: resolved.error.code === 'vault-missing' ? runErrorKeyMissing(request.enhancer.provider) : runErrorFromKey(resolved.error) };
  const apiKey = resolved.value;
  const scaled = await deps.scaleImage(image, request.enhancerImageMaxPx);
  if (!scaled.ok) return { ok: false, error: { category: 'engine', retryable: true, message: 'The atlas could not be resized for the enhancer.', details: scaled.error } };
  const key = buildEnhancerKey(request); // R39: its text carries the focus of the run's render
  const atlasFingerprint = await deps.fingerprintImage(scaled.value);
  const kept = request.enhancerSnapshot;
  if (kept !== undefined && kept.atlasFingerprint === atlasFingerprint && isSameEnhancerKey(kept.key, key)) {
    logGenerateText('[generate] enhancer skipped', 'Reusing the enhanced prompt of the last run.'); // R35, R41
    deps.onEnhancedPrompt(kept.enhancedPrompt);
    return { ok: true, value: kept.enhancedPrompt };
  }
  logGenerateText('[generate] enhancer request', key.text); // R35
  const answer = await deps.createPromptEnhancer(request.enhancer.provider).enhance({ model: request.enhancer.modelId, prompt: key.text, image: scaled.value, level: request.enhancerLevel }, { apiKey, signal: deps.signal });
  if (deps.signal.aborted) return { ok: false, error: { category: 'aborted', retryable: false, message: 'Cancelled.' } }; // an answer that arrives after Cancel is kept nowhere
  if (!answer.ok) return { ok: false, error: runErrorFromProvider(answer.error) };
  logGenerateText('[generate] enhancer answer', answer.value); // R35
  deps.onEnhancedPrompt(answer.value);
  deps.onEnhancerSnapshot({ key, atlasFingerprint, enhancedPrompt: answer.value }); // R41
  return { ok: true, value: answer.value };
}

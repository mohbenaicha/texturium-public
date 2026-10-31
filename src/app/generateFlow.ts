import type { WebGLRenderer } from 'three';
import { buildEnhancerText, buildImagePrompt, recipeForChannel } from '../generation';
import type { EnhancerChoice, GeneratedImage, ImageGenerator, PromptEnhancer, RecipeChannel, Result, RunError, RunStep } from '../generation';
import type { KeyVault, Provider } from '../keys';
import { DEFAULT_SELECTION_OPTIONS } from '../projection/engine';
import type {
  captureAtlas,
  CapturedAtlas,
  chooseCameras,
  createDefaultLayerValues,
  createSession,
  LoadedModel,
  ProjectionSession,
  SelectionResult,
  validateReturned,
} from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { returnedImageBlobKey } from '../projects/records/blobKeys';
import { logGenerateText } from './logGenerateText';
import { CURRENT_SCHEMA_VERSION } from '../projects/records/projectRecords';
import type { SavedSetRecord } from '../projects/records/savedSetRecord';
import { runErrorFromEngine, runErrorFromKey, runErrorFromProvider, runErrorFromStore } from './generateRunErrors';

const PROVIDER_NAMES: Record<Provider, string> = { gemini: 'Gemini', openai: 'OpenAI' };
// The capture step is two engine calls (choose, then render): each fills half of its bar.
const CHOOSE_SHARE = 0.5;

export interface GenerateInputs {
  projectId: string;
  prompt: string;
  channel: RecipeChannel; // the map being made: picks the prompt recipe (generate R30)
  references: Blob[];
  provider: Provider;
  modelId: string;
  resolutionKey: GenerateRequestResolution;
  sizePx: number; // the output size asked of the image model (R4)
  atlasSizePx: number; // the side of the atlas sent in (R16)
  quality: string | null;
  enhancer: EnhancerChoice;
  enhancerLevel: string | null; // the enhancer model's table level (R8), null when it has none
  enhancerImageMaxPx: number; // R29: the longest side of the atlas the enhancer sees
  referenceImageMaxPx: number | null; // R29: the longest side of each reference sent to the image model; null = as uploaded
  resume?: GenerateCheckpoint;
}
type GenerateRequestResolution = Parameters<ImageGenerator['generate']>[0]['resolutionKey'];

// What a failed run produced so far; a Retry passes it back as `resume` so no step is repeated (R9).
export interface GenerateCheckpoint {
  used?: Pick<GenerateInputs, 'prompt' | 'channel' | 'references' | 'enhancerImageMaxPx' | 'referenceImageMaxPx'>; // what the first attempt ran with: Retry ignores later edits to the prompt and references and later changes to the sizes (R9, R19, R29)
  captured?: { atlas: CapturedAtlas; selection: SelectionResult };
  enhancedPrompt?: string;
  image?: GeneratedImage;
}

export interface GenerateDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: {
    chooseCameras: typeof chooseCameras;
    captureAtlas: typeof captureAtlas;
    validateReturned: typeof validateReturned;
    createSession: typeof createSession;
    createDefaultLayerValues: typeof createDefaultLayerValues;
  };
  createImageGenerator: (provider: Provider) => ImageGenerator;
  createPromptEnhancer: (provider: Provider) => PromptEnhancer;
  keys: Pick<KeyVault, 'ensureUnlocked' | 'getKey'>;
  store: Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet'>;
  decodeImage: (image: Blob) => Promise<ImageBitmap>;
  scaleImage: (image: Blob, maxPx: number) => Promise<Result<Blob, string>>; // R29: scaleImageToMaxSide
  report: (step: RunStep, fraction: number) => void;
  onEnhancedPrompt: (text: string) => void;
  onAtlasCaptured: (atlasPng: Blob) => void; // the composite atlas, once captured (also after a Retry that reuses it): the run log row keeps it (R24, R25)
  onImageReturned: (image: GeneratedImage) => void; // the image the model returned, before it is validated (also after a Retry that reuses it): the run log row keeps a preview of it (R25)
  signal: AbortSignal;
  newId: () => string;
  now: () => Date;
}

export type GenerateOutcome =
  | { ok: true; value: { set: SavedSetRecord; session: ProjectionSession; enhancedPrompt: string; droppedAuxIds: string[] } }
  | { ok: false; error: RunError; step: RunStep; checkpoint: GenerateCheckpoint };

type StepFailure = { ok: false; error: RunError };
const failure = (error: RunError): StepFailure => ({ ok: false, error });
const cancelled = (): StepFailure => failure({ category: 'aborted', retryable: false, message: 'Cancelled.' });
const keyMissing = (provider: Provider): StepFailure => failure({ category: 'auth', retryable: false, message: `Add a ${PROVIDER_NAMES[provider]} key in Settings.` });

// R7, R9, R10, R11, R12, R14: one Generate run. Steps: capture views, enhance the prompt, generate the image, then validate, store the set
// and create the session. Any failure ends the run with no set kept and the checkpoint of what was produced; a cancel is an `aborted` failure.
export async function runGenerate(given: GenerateInputs, deps: GenerateDeps): Promise<GenerateOutcome> {
  const checkpoint: GenerateCheckpoint = { ...given.resume };
  checkpoint.used ??= { prompt: given.prompt, channel: given.channel, references: given.references, enhancerImageMaxPx: given.enhancerImageMaxPx, referenceImageMaxPx: given.referenceImageMaxPx };
  const inputs: GenerateInputs = { ...given, ...checkpoint.used };
  let step: RunStep = 'capture';
  const stop = (error: RunError): GenerateOutcome => ({ ok: false, error, step, checkpoint: { ...checkpoint } });
  const begin = (next: RunStep): StepFailure | null => {
    step = next;
    if (deps.signal.aborted) return cancelled();
    deps.report(next, 0);
    return null;
  };

  if (checkpoint.enhancedPrompt !== undefined) deps.onEnhancedPrompt(checkpoint.enhancedPrompt);
  if (checkpoint.enhancedPrompt === undefined || checkpoint.image === undefined) {
    const unlocked = await deps.keys.ensureUnlocked();
    if (!unlocked.ok) return stop(runErrorFromKey(unlocked.error));
  }

  const captureFailure = begin('capture') ?? (checkpoint.captured === undefined ? await capture(inputs, deps, checkpoint) : null);
  if (captureFailure) return stop(captureFailure.error);
  const captured = checkpoint.captured!;
  deps.onAtlasCaptured(captured.atlas.png);

  if (checkpoint.enhancedPrompt === undefined) {
    const failed = begin('enhance') ?? (await enhance(inputs, deps, captured.atlas.png, checkpoint));
    if (failed) return stop(failed.error);
  }
  const enhancedPrompt = checkpoint.enhancedPrompt!;

  if (checkpoint.image === undefined) {
    const failed = begin('generate') ?? (await generate(inputs, deps, captured.atlas.png, enhancedPrompt, checkpoint));
    if (failed) return stop(failed.error);
  }
  const image = checkpoint.image!;
  deps.onImageReturned(image);

  const interrupted = begin('validate');
  if (interrupted) return stop(interrupted.error);
  const saved = await validateAndKeep(inputs, deps, captured, enhancedPrompt, image, checkpoint);
  if (!saved.ok) return stop(saved.error);
  return { ok: true, value: { ...saved.value, enhancedPrompt, droppedAuxIds: listDroppedRequiredViews(captured.selection.selection,captured.atlas.atlas.droppedAuxIds) } };
}

async function capture(inputs: GenerateInputs, deps: GenerateDeps, checkpoint: GenerateCheckpoint): Promise<StepFailure | null> {
  const chosen = deps.engine.chooseCameras(deps.renderer, deps.model, DEFAULT_SELECTION_OPTIONS, {
    signal: deps.signal,
    onProgress: (update) => deps.report('capture', update.fraction * CHOOSE_SHARE),
  });
  if (!chosen.ok) return failure(runErrorFromEngine(chosen.error));
  const atlas = await deps.engine.captureAtlas(deps.renderer, deps.model, chosen.value, inputs.atlasSizePx, {
    signal: deps.signal,
    onProgress: (update) => deps.report('capture', CHOOSE_SHARE + update.fraction * (1 - CHOOSE_SHARE)),
  });
  if (!atlas.ok) return failure(runErrorFromEngine(atlas.error));
  checkpoint.captured = { atlas: atlas.value, selection: chosen.value };
  return null;
}

async function enhance(inputs: GenerateInputs, deps: GenerateDeps, atlasPng: Blob, checkpoint: GenerateCheckpoint): Promise<StepFailure | null> {
  const apiKey = deps.keys.getKey(inputs.enhancer.provider);
  if (apiKey === null) return keyMissing(inputs.enhancer.provider);
  const scaled = await deps.scaleImage(atlasPng, inputs.enhancerImageMaxPx);
  if (!scaled.ok) return failure({ category: 'engine', retryable: true, message: 'The atlas could not be resized for the enhancer.', details: scaled.error });
  const text = buildEnhancerText(recipeForChannel(inputs.channel), inputs.prompt);
  logGenerateText('[generate] enhancer request', text); // R35
  const answer = await deps.createPromptEnhancer(inputs.enhancer.provider).enhance({ model: inputs.enhancer.modelId, prompt: text, atlas: scaled.value, level: inputs.enhancerLevel }, { apiKey, signal: deps.signal });
  if (!answer.ok) return failure(runErrorFromProvider(answer.error));
  logGenerateText('[generate] enhancer answer', answer.value); // R35
  checkpoint.enhancedPrompt = answer.value;
  deps.onEnhancedPrompt(answer.value);
  return null;
}

async function generate(inputs: GenerateInputs, deps: GenerateDeps, atlasPng: Blob, description: string, checkpoint: GenerateCheckpoint): Promise<StepFailure | null> {
  const apiKey = deps.keys.getKey(inputs.provider);
  if (apiKey === null) return keyMissing(inputs.provider);
  const references = await scaleReferences(inputs, deps);
  if (!references.ok) return failure({ category: 'engine', retryable: true, message: 'A reference image could not be resized.', details: references.error });
  const prompt = buildImagePrompt({ recipe: recipeForChannel(inputs.channel), description, referenceCount: references.value.length });
  logGenerateText('[generate] image prompt', prompt); // R35
  const answer = await deps.createImageGenerator(inputs.provider).generate(
    { model: inputs.modelId, prompt, atlas: atlasPng, references: references.value, resolutionKey: inputs.resolutionKey, sizePx: inputs.sizePx, quality: inputs.quality },
    { apiKey, signal: deps.signal },
  );
  if (!answer.ok) return failure(runErrorFromProvider(answer.error));
  checkpoint.image = answer.value;
  return null;
}

// R29: the references as they are sent: each one scaled down to the reference size, or untouched for Original (null).
async function scaleReferences(inputs: GenerateInputs, deps: GenerateDeps): Promise<{ ok: true; value: Blob[] } | { ok: false; error: string }> {
  if (inputs.referenceImageMaxPx === null) return { ok: true, value: inputs.references };
  const sent: Blob[] = [];
  for (const reference of inputs.references) {
    const scaled = await deps.scaleImage(reference, inputs.referenceImageMaxPx);
    if (!scaled.ok) return scaled;
    sent.push(scaled.value);
  }
  return { ok: true, value: sent };
}

// R49: the saved selection lists only the aux views the atlas kept; the coverage reached by selection stays as it was.
function keepOnlyLaidOutAuxViews(selection: SelectionResult['selection'], droppedAuxIds: string[]): SelectionResult['selection'] {
  if (droppedAuxIds.length === 0) return selection;
  const keptRequired = selection.auxCameraIds.slice(0, selection.requiredAuxCount).filter((id) => !droppedAuxIds.includes(id));
  return { ...selection, auxCameraIds: selection.auxCameraIds.filter((id) => !droppedAuxIds.includes(id)), requiredAuxCount: keptRequired.length };
}

// R50: only a dropped required view is worth telling the user about; a dropped fill view is not.
function listDroppedRequiredViews(selection: SelectionResult['selection'], droppedAuxIds: string[]): string[] {
  if (droppedAuxIds.length === 0) return droppedAuxIds;
  const required = selection.auxCameraIds.slice(0, selection.requiredAuxCount);
  return droppedAuxIds.filter((id) => required.includes(id));
}

type KeepResult ={ ok: true; value: { set: SavedSetRecord; session: ProjectionSession } } | StepFailure;

// R9, R11, R12: validate the image, decode it, save the record, then the file, then create the session. Every failure after the record
// was saved deletes the set again; a failed validation drops the image from the checkpoint so Retry asks for a new one.
async function validateAndKeep(
  inputs: GenerateInputs,
  deps: GenerateDeps,
  captured: NonNullable<GenerateCheckpoint['captured']>,
  enhancedPrompt: string,
  image: GeneratedImage,
  checkpoint: GenerateCheckpoint,
): Promise<KeepResult> {
  const returned = await deps.engine.validateReturned(image.blob, captured.atlas.atlas);
  if (!returned.ok) {
    delete checkpoint.image;
    const error = runErrorFromEngine(returned.error);
    return failure(error.category === 'aborted' ? error : { ...error, category: 'validation', retryable: true });
  }
  let bitmap: ImageBitmap;
  try {
    bitmap = await deps.decodeImage(image.blob);
  } catch (problem) {
    delete checkpoint.image;
    return failure({ category: 'validation', retryable: true, message: 'The returned file is not a readable image.', details: problem instanceof Error ? problem.message : String(problem) });
  }
  if (deps.signal.aborted) {
    bitmap.close();
    return cancelled();
  }

  const setId = deps.newId();
  const newSet = {
    id: setId,
    createdAt: deps.now().toISOString(),
    prompt: inputs.prompt,
    enhancedPrompt,
    provider: inputs.provider,
    modelId: inputs.modelId,
    atlas: captured.atlas.atlas,
    cameras: captured.atlas.cameras,
    selection: keepOnlyLaidOutAuxViews(captured.selection.selection, captured.atlas.atlas.droppedAuxIds),
    returnedImage: { ...returned.value, blobKey: returnedImageBlobKey(setId) },
    layerValues: deps.engine.createDefaultLayerValues(),
    status: 'ready' as const,
  };
  const abandon = async (error: RunError): Promise<StepFailure> => {
    bitmap.close();
    await deps.store.deleteSet(setId); // best effort: removes the record and any file already written
    return failure(error);
  };

  const recorded = await deps.store.saveSet(inputs.projectId, newSet);
  if (!recorded.ok) {
    bitmap.close();
    return failure(runErrorFromStore(recorded.error));
  }
  const written = await deps.store.writeBlob(inputs.projectId, newSet.returnedImage.blobKey, image.blob);
  if (!written.ok) return abandon(runErrorFromStore(written.error));
  const session = await deps.engine.createSession(deps.renderer, deps.model, newSet, bitmap, [], {
    signal: deps.signal,
    onProgress: (update) => deps.report('validate', update.fraction),
  });
  if (!session.ok) return abandon(runErrorFromEngine(session.error));
  if (deps.signal.aborted) {
    session.value.dispose();
    return abandon(cancelled().error);
  }
  return { ok: true, value: { set: { ...newSet, schemaVersion: CURRENT_SCHEMA_VERSION, projectId: inputs.projectId }, session: session.value } };
}

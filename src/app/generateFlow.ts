import type { WebGLRenderer } from 'three';
import { buildEnhancerKey, buildImagePrompt, isSameEnhancerKey, recipeForChannel } from '../generation';
import type { AtlasRender, EnhancerChoice, EnhancerSnapshot, GeneratedImage, ImageGenerator, PromptEnhancer, RecipeChannel, Result, RunError, RunStep } from '../generation';
import type { KeyVault, Provider } from '../keys';
import type {
  captureAtlas,
  CapturedAtlas,
  chooseCameras,
  createDefaultLayerValues,
  createSession,
  LoadedModel,
  ProjectionSession,
  SelectionResult,
  SnapshotLook,
  validateReturned,
} from '../projection/engine';
import type { ProjectStore } from '../projects/ProjectStore';
import { returnedImageBlobKey } from '../projects/records/blobKeys';
import { logGenerateText } from './logGenerateText';
import { CURRENT_SCHEMA_VERSION } from '../projects/records/projectRecords';
import type { SavedSetRecord } from '../projects/records/savedSetRecord';
import { captureViews } from './captureViews';
import { runErrorFromEngine, runErrorFromKey, runErrorFromProvider, runErrorFromStore } from './generateRunErrors';

const PROVIDER_NAMES: Record<Provider, string> = { gemini: 'Gemini', openai: 'OpenAI' };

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
  atlasRender: AtlasRender; // how its snapshots are drawn (R37)
  tileBorder: boolean; // a white border around every tile (R40)
  quality: string | null;
  enhancer: EnhancerChoice;
  enhancerLevel: string | null; // the enhancer model's table level (R8), null when it has none
  enhancerImageMaxPx: number; // R29: the longest side of the atlas the enhancer sees
  referenceImageMaxPx: number | null; // R29: the longest side of each reference sent to the image model; null = as uploaded
  enhancerSnapshot?: EnhancerSnapshot; // R41: the last enhancer call; its answer is reused when this run would ask the same of the enhancer
  resume?: GenerateCheckpoint;
}
type GenerateRequestResolution = Parameters<ImageGenerator['generate']>[0]['resolutionKey'];

// What a failed run produced so far; a Retry passes it back as `resume` so no step is repeated (R9).
export interface GenerateCheckpoint {
  used?: Pick<GenerateInputs, 'prompt' | 'channel' | 'atlasRender' | 'references' | 'enhancerImageMaxPx' | 'referenceImageMaxPx'>; // what the first attempt ran with: Retry ignores later edits to the prompt and references and later changes to the sizes (R9, R19, R29)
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
  snapshotLook: () => SnapshotLook; // R37: the viewport's scene as shown, used when the atlas render is 'viewport'
  decodeImage: (image: Blob) => Promise<ImageBitmap>;
  scaleImage: (image: Blob, maxPx: number) => Promise<Result<Blob, string>>; // R29: scaleImageToMaxSide
  fingerprintImage: (image: Blob) => Promise<string>; // R41: generation's fingerprintImage
  waitForPaint: () => Promise<void>; // viewport-layout R35: the projecting overlay is on screen before the engine blocks the page
  report: (step: RunStep, fraction: number) => void;
  onEnhancedPrompt: (text: string) => void;
  onEnhancerSnapshot: (snapshot: EnhancerSnapshot) => void; // R41: the enhancer was called: the call, to be kept for the next run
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
  checkpoint.used ??= { prompt: given.prompt, channel: given.channel, atlasRender: given.atlasRender, references: given.references, enhancerImageMaxPx: given.enhancerImageMaxPx, referenceImageMaxPx: given.referenceImageMaxPx };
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
  const captured = await captureViews(inputs, deps, (fraction) => deps.report('capture', fraction)); // R37: the same capture as the preview
  if (!captured.ok) return failure(runErrorFromEngine(captured.error));
  checkpoint.captured = captured.value;
  return null;
}

async function enhance(inputs: GenerateInputs, deps: GenerateDeps, atlasPng: Blob, checkpoint: GenerateCheckpoint): Promise<StepFailure | null> {
  const apiKey = deps.keys.getKey(inputs.enhancer.provider);
  if (apiKey === null) return keyMissing(inputs.enhancer.provider);
  const scaled = await deps.scaleImage(atlasPng, inputs.enhancerImageMaxPx);
  if (!scaled.ok) return failure({ category: 'engine', retryable: true, message: 'The atlas could not be resized for the enhancer.', details: scaled.error });
  const key = buildEnhancerKey(inputs); // R39: its text carries the focus of the run's render
  const atlasFingerprint = await deps.fingerprintImage(scaled.value);
  const kept = inputs.enhancerSnapshot;
  if (kept !== undefined && kept.atlasFingerprint === atlasFingerprint && isSameEnhancerKey(kept.key, key)) {
    logGenerateText('[generate] enhancer skipped', 'Reusing the enhanced prompt of the last run.'); // R35, R41
    checkpoint.enhancedPrompt = kept.enhancedPrompt;
    deps.onEnhancedPrompt(kept.enhancedPrompt);
    return null;
  }
  logGenerateText('[generate] enhancer request', key.text); // R35
  const answer = await deps.createPromptEnhancer(inputs.enhancer.provider).enhance({ model: inputs.enhancer.modelId, prompt: key.text, atlas: scaled.value, level: inputs.enhancerLevel }, { apiKey, signal: deps.signal });
  if (!answer.ok) return failure(runErrorFromProvider(answer.error));
  logGenerateText('[generate] enhancer answer', answer.value); // R35
  checkpoint.enhancedPrompt = answer.value;
  deps.onEnhancedPrompt(answer.value);
  deps.onEnhancerSnapshot({ key, atlasFingerprint, enhancedPrompt: answer.value }); // R41
  return null;
}

async function generate(inputs: GenerateInputs, deps: GenerateDeps, atlasPng: Blob, description: string, checkpoint: GenerateCheckpoint): Promise<StepFailure | null> {
  const apiKey = deps.keys.getKey(inputs.provider);
  if (apiKey === null) return keyMissing(inputs.provider);
  const references = await scaleReferences(inputs, deps);
  if (!references.ok) return failure({ category: 'engine', retryable: true, message: 'A reference image could not be resized.', details: references.error });
  const prompt = buildImagePrompt({ recipe: recipeForChannel(inputs.channel, inputs.atlasRender), description, referenceCount: references.value.length });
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
  await deps.waitForPaint();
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

import type { WebGLRenderer } from 'three';
import type { EnhancerChoice, GeneratedImage, ImageGenerator, PromptEnhancer, ResolutionKey, RunError } from '../../generation';
import { buildMaskDecomposition, buildMaskDescribeText, MASK_COMPONENT_LIMITS, type ExistingMaterial } from '../../generation/masks/maskPrompts';
import type { Provider, ProviderKeySource } from '../../keys';
import { paletteFor, runDescribeStep, type Component, type StepOutcome } from '../../materialMasks';
import type { captureAtlas, captureLabelledSheet, chooseCameras, createDefaultLayerValues, createSession, LoadedModel, ProjectionSession, validateReturned } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { logGenerateText } from '../logGenerateText';
import { runErrorFromEngine, runErrorFromKey, runErrorFromProvider, runErrorFromStore, runErrorKeyMissing } from '../generateRunErrors';
import { captureMaskViews, type CaptureMaskViewsResult } from './captureMaskViews';
import { readAlbedoInForce, type AlbedoReaders, type SourceMaterial } from './readAlbedoInForce';
import { keepMaskSet } from './keepMaskSet';
import { pickComponentIds } from './pickComponentIds';
import { startMaskMatching, type MaskMatching, type MaskMatchingDeps } from './startMaskMatching';

export type MaskRunStep = 'capture' | 'describe' | 'generate' | 'validate';

export interface MaskRunInputs {
  projectId: string;
  prompt: string; // "Describe the materials (optional)": appended to the describe request, never sent to the image model
  provider: Provider;
  modelId: string;
  resolutionKey: ResolutionKey;
  sizePx: number;
  atlasSizePx: number;
  quality: string | null;
  describe: EnhancerChoice; // the describe model
  describeLevel: string | null;
  enhancerImageMaxPx: number; // the labelled sheet's longest side (generate R29)
  materials: SourceMaterial[]; // every material of the model: the source albedo is the image in force on all of them (textures R24)
  replaceCurrent?: boolean; // mask-mode R25: written into the set's plan
  resume?: MaskRunCheckpoint;
}

// What a failed run produced so far; a Retry passes it back as `resume` so no step is repeated (mask-generation R11).
export interface MaskRunCheckpoint {
  used?: Pick<MaskRunInputs, 'prompt' | 'enhancerImageMaxPx'>; // Retry ignores later edits of the prompt and of the sheet size
  captured?: CaptureMaskViewsResult;
  components?: Component[];
  componentIds?: string[]; // one per component: a row's id when the describe step reused its name, else a fresh one (mask-generation R24)
  image?: GeneratedImage;
}

export interface MaskRunDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: {
    chooseCameras: typeof chooseCameras;
    captureAtlas: typeof captureAtlas;
    captureLabelledSheet: typeof captureLabelledSheet;
    validateReturned: typeof validateReturned;
    createSession: typeof createSession;
    createDefaultLayerValues: typeof createDefaultLayerValues;
  };
  createImageGenerator: (provider: Provider) => ImageGenerator;
  createPromptEnhancer: (provider: Provider) => PromptEnhancer;
  keys: Pick<ProviderKeySource, 'ensureUnlocked' | 'resolveKey'>;
  store: Pick<ProjectStore, 'loadProject' | 'readBlob' | 'saveSet' | 'writeBlob' | 'deleteSet' | 'saveMaskMatches'>;
  ensureMasksPackage: () => Promise<void>; // mask-generation R5: asked before the first paid call; never rejects
  matching: MaskMatchingDeps; // the shipped table and vectors, and the embedder when the package is there (R12)
  readModelAlbedo?: AlbedoReaders['readModelAlbedo']; // the model's own albedo of a material, when no picture overrides it (textures R25)
  decodeImage: (image: Blob) => Promise<ImageBitmap>;
  waitForPaint: () => Promise<void>;
  report: (step: MaskRunStep, fraction: number) => void;
  onSheetCaptured: (sheetPng: Blob) => void; // the labelled sheet, once captured (also after a Retry that reuses it): the run log row keeps it (R13)
  onComponents: (components: ReadonlyArray<Component & { hex: string }>) => void; // the components with their palette colours (R13)
  onAtlasCaptured: (atlasPng: Blob) => void;
  onImageReturned: (image: GeneratedImage) => void;
  signal: AbortSignal;
  newId: () => string;
  now: () => Date;
}

export type MaskOutcome = { ok: true; value: { set: SavedSetRecord; session: ProjectionSession } } | { ok: false; error: RunError; step: MaskRunStep; checkpoint: MaskRunCheckpoint };

type StepFailure = { ok: false; error: RunError };
const failure = (error: RunError): StepFailure => ({ ok: false, error });
const CANCELLED: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };
const NO_SOURCE = 'Bake or apply one albedo to the whole model first.';
const NO_USABLE_LIST = 'The describe model did not return a usable list of components.';

/**
 * mask-generation R3-R12, R14-R16: one mask run. Steps: key unlock, the masks package question, capture (atlas and labelled sheet), describe, matching in the
 * background, the one image call, then validate, save and open the set. At most 3 paid calls; any failure or Cancel before the set is kept saves nothing
 * and returns the checkpoint of what was produced (components kept, so Retry after a failed image call does not describe again).
 */
export async function runMaskGenerate(given: MaskRunInputs, deps: MaskRunDeps): Promise<MaskOutcome> {
  const checkpoint: MaskRunCheckpoint = { ...given.resume };
  checkpoint.used ??= { prompt: given.prompt, enhancerImageMaxPx: given.enhancerImageMaxPx };
  const inputs: MaskRunInputs = { ...given, ...checkpoint.used };
  let step: MaskRunStep = 'capture';
  let matching: MaskMatching | null = null;
  const stop = (error: RunError): MaskOutcome => {
    matching?.cancel(); // nothing is kept, so a result that arrives later is written nowhere
    return { ok: false, error, step, checkpoint: { ...checkpoint } };
  };
  const begin = (next: MaskRunStep): StepFailure | null => {
    step = next;
    if (deps.signal.aborted) return failure(CANCELLED);
    deps.report(next, 0);
    return null;
  };

  const interrupted = begin('capture');
  if (interrupted) return stop(interrupted.error);
  const source = await readSourceAlbedo(inputs, deps);
  if (!source.ok) return stop(source.error);

  const unlocked = await deps.keys.ensureUnlocked();
  if (!unlocked.ok) return stop(runErrorFromKey(unlocked.error));
  if (checkpoint.components === undefined) await deps.ensureMasksPackage();

  if (checkpoint.captured === undefined) {
    const failed = await capture(inputs, deps, source.value.blob, checkpoint);
    if (failed) return stop(failed.error);
  }
  const captured = checkpoint.captured!;
  deps.onSheetCaptured(captured.sheetPng);
  deps.onAtlasCaptured(captured.atlas.png);

  if (checkpoint.components === undefined) {
    const failed = begin('describe') ?? (await describeMaterials(inputs, deps, captured.sheetPng, checkpoint));
    if (failed) return stop(failed.error);
  }
  const components = checkpoint.components!;
  deps.onComponents(components.map((component, index) => ({ ...component, hex: paletteFor(components.length)[index]!.hex })));
  matching = startMaskMatching(components, deps.matching); // R12: in the background, never awaited here

  if (checkpoint.image === undefined) {
    const failed = begin('generate') ?? (await generate(inputs, deps, captured.atlas.png, components, checkpoint));
    if (failed) return stop(failed.error);
  }
  const image = checkpoint.image!;
  deps.onImageReturned(image);

  const finishing = begin('validate');
  if (finishing) return stop(finishing.error);
  const kept = await keepMaskSet(
    { projectId: inputs.projectId, userPrompt: inputs.prompt, provider: inputs.provider, modelId: inputs.modelId, resolutionKey: inputs.resolutionKey, quality: inputs.quality, describe: inputs.describe, components, ...(checkpoint.componentIds === undefined ? {} : { componentIds: checkpoint.componentIds }), albedo: { pictureId: source.value.id, blob: source.value.blob }, captured, image, matching, ...(inputs.replaceCurrent === true ? { replaceCurrent: true } : {}) },
    { ...deps, report: (fraction) => deps.report('validate', fraction) },
  );
  if (!kept.ok) {
    if (kept.dropImage) delete checkpoint.image; // Retry asks the image model again
    return stop(kept.error);
  }
  return { ok: true, value: kept.value };
}

export type SourceOutcome = { ok: true; value: { id: string | null; blob: Blob } } | StepFailure; // id null: the model's own albedo

// mask-generation R4: the one albedo picture that is in force on every material is what the atlas is drawn from and what is shown under the masks.
export async function readSourceAlbedo(inputs: Pick<MaskRunInputs, 'projectId' | 'materials'>, deps: Pick<MaskRunDeps, 'readModelAlbedo'> & { store: Pick<MaskRunDeps['store'], 'loadProject' | 'readBlob'> }): Promise<SourceOutcome> {
  const loaded = await deps.store.loadProject(inputs.projectId);
  if (!loaded.ok) return failure(runErrorFromStore(loaded.error));
  const read = await readAlbedoInForce(loaded.value, inputs.materials, { readPictureBlob: (blobKey) => deps.store.readBlob(inputs.projectId, blobKey), ...(deps.readModelAlbedo === undefined ? {} : { readModelAlbedo: deps.readModelAlbedo }) });
  if (!read.ok) return read.reason === 'none' ? failure({ category: 'validation', retryable: false, message: NO_SOURCE }) : failure({ category: 'storage-failed', retryable: false, message: 'The albedo picture could not be read.' });
  return { ok: true, value: { id: read.value.id, blob: read.value.blob } };
}

async function capture(inputs: MaskRunInputs, deps: MaskRunDeps, albedoBlob: Blob, checkpoint: MaskRunCheckpoint): Promise<StepFailure | null> {
  let albedo: ImageBitmap;
  try {
    albedo = await deps.decodeImage(albedoBlob);
  } catch (problem) {
    return failure({ category: 'engine', retryable: false, message: 'The albedo picture could not be read.', details: problem instanceof Error ? problem.message : String(problem) });
  }
  try {
    const result = await captureMaskViews({ atlasSizePx: inputs.atlasSizePx, sheetMaxPx: inputs.enhancerImageMaxPx }, albedo, deps, (fraction) => deps.report('capture', fraction));
    if (!result.ok) return failure(runErrorFromEngine(result.error));
    checkpoint.captured = result.value;
    return null;
  } finally {
    albedo.close();
  }
}

// mask-generation R7, R14, R16: the describe call through the describe model, read and repaired by the mask core (at most 2 calls).
export async function describeMaterials(inputs: Pick<MaskRunInputs, 'describe' | 'describeLevel' | 'prompt' | 'projectId' | 'replaceCurrent'>, deps: Pick<MaskRunDeps, 'keys' | 'createPromptEnhancer' | 'signal'> & { store: Pick<MaskRunDeps['store'], 'loadProject'> }, sheet: Blob, checkpoint: Pick<MaskRunCheckpoint, 'components' | 'componentIds'>): Promise<StepFailure | null> {
  const existing = await readExistingMaterials(inputs, deps.store);
  const { provider, modelId } = inputs.describe;
  let askFailure: RunError | null = null;
  const ask = async (text: string): Promise<StepOutcome<string>> => {
    const resolved = await deps.keys.resolveKey(provider, deps.signal);
    if (!resolved.ok) {
      askFailure = resolved.error.code === 'vault-missing' ? runErrorKeyMissing(provider) : runErrorFromKey(resolved.error);
      return { ok: false, message: askFailure.message };
    }
    const answer = await deps.createPromptEnhancer(provider).enhance({ model: modelId, prompt: text, image: sheet, level: inputs.describeLevel }, { apiKey: resolved.value, signal: deps.signal });
    if (!answer.ok) {
      askFailure = { ...runErrorFromProvider(answer.error), message: `Describe step: ${answer.error.message}` };
      return { ok: false, message: askFailure.message };
    }
    return { ok: true, value: answer.value };
  };
  const described = await runDescribeStep({ ask, userText: inputs.prompt, signal: deps.signal, limits: MASK_COMPONENT_LIMITS, instruction: buildMaskDescribeText('', existing) });
  if (deps.signal.aborted) return failure(CANCELLED);
  if (!described.ok) return failure(askFailure ?? { category: 'validation', retryable: true, message: described.message === NO_USABLE_LIST ? NO_USABLE_LIST : described.message });
  checkpoint.components = described.value.map((component) => ({ name: component.name, description: component.description, location: component.location }));
  checkpoint.componentIds = pickComponentIds(checkpoint.components, existing, () => crypto.randomUUID()); // R24: kept with the components, so a Retry does not change them
  return null;
}

// mask-generation R24: the rows of the project's masks, when there are some and Replace current masks is off; a record that cannot be read gives none and never fails the run.
async function readExistingMaterials(inputs: Pick<MaskRunInputs, 'projectId' | 'replaceCurrent'>, store: Pick<MaskRunDeps['store'], 'loadProject'>): Promise<ExistingMaterial[]> {
  if (inputs.replaceCurrent === true) return [];
  try {
    const loaded = await store.loadProject(inputs.projectId);
    const masks = loaded.ok ? loaded.value.masks : undefined;
    if (masks === undefined) return [];
    return masks.core.rows.map((row, label) => ({ id: masks.componentIds[label]!, name: row.name, description: row.description, material: row.defaultMaterial }));
  } catch {
    return [];
  }
}

// mask-generation R9, R10: the one image call; never retried by the run.
async function generate(inputs: MaskRunInputs, deps: MaskRunDeps, atlasPng: Blob, components: ReadonlyArray<Component>, checkpoint: MaskRunCheckpoint): Promise<StepFailure | null> {
  const resolved = await deps.keys.resolveKey(inputs.provider, deps.signal);
  if (!resolved.ok) return failure(resolved.error.code === 'vault-missing' ? runErrorKeyMissing(inputs.provider) : runErrorFromKey(resolved.error));
  const prompt = buildMaskDecomposition(components);
  logGenerateText('[generate] mask decomposition prompt', prompt);
  const answer = await deps.createImageGenerator(inputs.provider).generate(
    { model: inputs.modelId, prompt, images: [atlasPng], references: [], resolutionKey: inputs.resolutionKey, sizePx: inputs.sizePx, quality: inputs.quality },
    { apiKey: resolved.value, signal: deps.signal },
  );
  if (deps.signal.aborted) return failure(CANCELLED); // a late answer is dropped
  if (!answer.ok) return failure(runErrorFromProvider(answer.error));
  checkpoint.image = answer.value;
  return null;
}

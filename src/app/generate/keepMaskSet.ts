import type { WebGLRenderer } from 'three';
import type { EnhancerChoice, GeneratedImage, RunError } from '../../generation';
import type { Component, MaterialMatch } from '../../materialMasks';
import type { createDefaultLayerValues, createSession, LoadedModel, ProjectionSession, validateReturned } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import { SET_SCHEMA_VERSION, type SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { Provider } from '../../keys';
import { runErrorFromEngine, runErrorFromStore } from '../generateRunErrors';
import { buildMaskSetRecord } from './buildMaskSetRecord';
import type { CaptureMaskViewsResult } from './captureMaskViews';
import type { MaskMatching } from './startMaskMatching';

export interface KeepMaskSetDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: { validateReturned: typeof validateReturned; createSession: typeof createSession; createDefaultLayerValues: typeof createDefaultLayerValues };
  store: Pick<ProjectStore, 'saveSet' | 'writeBlob' | 'deleteSet' | 'saveMaskMatches'>;
  decodeImage: (image: Blob) => Promise<ImageBitmap>;
  waitForPaint: () => Promise<void>;
  report: (fraction: number) => void;
  signal: AbortSignal;
  newId: () => string;
  now: () => Date;
}

export interface KeepMaskSetRequest {
  projectId: string;
  userPrompt: string;
  provider: Provider;
  modelId: string;
  resolutionKey: Parameters<typeof buildMaskSetRecord>[0]['resolutionKey'];
  quality: string | null;
  describe: EnhancerChoice;
  components: ReadonlyArray<Component>;
  componentIds?: readonly string[]; // one per component (mask-generation R24); minted when absent
  albedo: { pictureId: string | null; blob: Blob }; // pictureId null: the model's own albedo (textures R24)
  replaceCurrent?: boolean; // mask-mode R25
  captured: CaptureMaskViewsResult;
  image: GeneratedImage;
  matching: MaskMatching;
}

export type KeepMaskSetOutcome = { ok: true; value: { set: SavedSetRecord; session: ProjectionSession } } | { ok: false; error: RunError; dropImage: boolean };

const failure = (error: RunError, dropImage = false): KeepMaskSetOutcome => ({ ok: false, error, dropImage });
const CANCELLED: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };

/**
 * mask-generation R15, R16 and generate R9, R11, R12: validate the returned atlas, decode it and the albedo (the underlay), save the record, then the file,
 * then open the session. Every failure after the record was saved deletes the set again; a failed validation says the image is to be asked for anew.
 */
export async function keepMaskSet(request: KeepMaskSetRequest, deps: KeepMaskSetDeps): Promise<KeepMaskSetOutcome> {
  const returned = await deps.engine.validateReturned(request.image.blob, request.captured.atlas.atlas);
  if (!returned.ok) {
    const error = runErrorFromEngine(returned.error);
    return failure(error.category === 'aborted' ? error : { ...error, category: 'validation', retryable: true }, true);
  }
  let bitmap: ImageBitmap | null = null;
  let underlay: ImageBitmap | null = null;
  const closeBoth = (): void => {
    bitmap?.close();
    underlay?.close();
  };
  try {
    bitmap = await deps.decodeImage(request.image.blob);
  } catch (problem) {
    return failure({ category: 'validation', retryable: true, message: 'The returned file is not a readable image.', details: problem instanceof Error ? problem.message : String(problem) }, true);
  }
  try {
    underlay = await deps.decodeImage(request.albedo.blob);
  } catch (problem) {
    closeBoth();
    return failure({ category: 'engine', retryable: true, message: 'The albedo picture could not be read.', details: problem instanceof Error ? problem.message : String(problem) });
  }
  if (deps.signal.aborted) {
    closeBoth();
    return failure(CANCELLED);
  }

  const setId = deps.newId();
  const ready: MaterialMatch[] | null = request.matching.ready();
  const newSet = buildMaskSetRecord({
    setId,
    createdAt: deps.now().toISOString(),
    userPrompt: request.userPrompt,
    describeModelId: request.describe.modelId,
    provider: request.provider,
    modelId: request.modelId,
    resolutionKey: request.resolutionKey,
    quality: request.quality,
    components: request.components,
    ...(request.componentIds === undefined ? {} : { componentIds: request.componentIds }),
    matches: ready,
    albedoPictureId: request.albedo.pictureId,
    ...(request.replaceCurrent === true ? { replaceCurrent: true } : {}),
    atlas: request.captured.atlas.atlas,
    cameras: request.captured.atlas.cameras,
    selection: request.captured.selection.selection,
    imageRecord: returned.value,
    layerValues: deps.engine.createDefaultLayerValues(),
  });
  const abandon = async (error: RunError): Promise<KeepMaskSetOutcome> => {
    closeBoth();
    await deps.store.deleteSet(setId); // best effort: removes the record and any file already written
    return failure(error);
  };

  const recorded = await deps.store.saveSet(request.projectId, newSet);
  if (!recorded.ok) {
    closeBoth();
    return failure(runErrorFromStore(recorded.error));
  }
  const written = await deps.store.writeBlob(request.projectId, newSet.images[0]!.blobKey, request.image.blob);
  if (!written.ok) return abandon(runErrorFromStore(written.error));
  await deps.waitForPaint();
  const session = await deps.engine.createSession(deps.renderer, deps.model, { ...newSet, palette: newSet.maskPlan!.palette }, bitmap, [], { signal: deps.signal, onProgress: (update) => deps.report(update.fraction) }, { underlay });
  if (!session.ok) return abandon(runErrorFromEngine(session.error));
  if (deps.signal.aborted) {
    session.value.dispose();
    return abandon(CANCELLED);
  }
  if (ready === null) request.matching.attach(setId, deps.store.saveMaskMatches); // R12: written when ready, also after the set is open
  return { ok: true, value: { set: { ...newSet, schemaVersion: SET_SCHEMA_VERSION, projectId: request.projectId }, session: session.value } };
}

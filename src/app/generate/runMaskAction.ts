import type { StoreApi } from 'zustand';
import { describeGenerateAvailability, findCatalogModel, listAtlasSizes, optionsForModel, pickEnhancerModel, type GenerateState, type RunLogActions } from '../../generation';
import type { ProjectionSession } from '../../projection/engine';
import type { SourceMaterial } from './readAlbedoInForce';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { SAVED_NOT_OPENED } from '../generateAction';
import type { ImageSizeCaps } from '../buildGenerateInputs';
import { IMAGE_PREVIEW_SIDE, waitForPreviews } from './collectRunPreviews';
import type { MaskOutcome, MaskRunCheckpoint, MaskRunDeps, MaskRunInputs, runMaskGenerate } from './runMaskGenerate';
import { describeRunError } from './trackGenerationRun';

// What Retry needs: the failed run's checkpoint and the run log row that run wrote (mask-generation R11).
export interface RetryMaskState {
  checkpoint: MaskRunCheckpoint;
  logId: string;
}

export interface MaskActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runMaskGenerate;
  runDeps: Omit<MaskRunDeps, 'signal' | 'report' | 'onSheetCaptured' | 'onComponents' | 'onAtlasCaptured' | 'onImageReturned'>;
  materials: SourceMaterial[]; // every material of the shown model: the source albedo is the picture in force on all of them
  signal: AbortSignal;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token): nothing more is written to the panel
  log: Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setImage' | 'setMaskSheet' | 'setMaskComponents' | 'finish'>;
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>;
  loadImageSizes: () => Promise<ImageSizeCaps>;
  now: () => number; // ms since the epoch
  resume?: RetryMaskState;
}

const ATLAS_PREVIEW_SIDE = 2048;

// mask-generation R2: the panel's fields as the inputs of one mask run; null when the model, its output size, the atlas size or the describe model cannot be found (the button would be disabled).
function buildMaskInputs(projectId: string, state: GenerateState, sizes: ImageSizeCaps, materials: SourceMaterial[], resume?: MaskRunCheckpoint): MaskRunInputs | null {
  const { provider, modelId, resolutionKey } = state;
  const model = findCatalogModel(state.catalog, provider, modelId);
  const describe = pickEnhancerModel(state);
  if (provider === null || modelId === null || resolutionKey === null || model === null || describe === null) return null;
  const output = optionsForModel(model, state.maxTextureSize).resolutions.find((option) => option.key === resolutionKey);
  const atlas = listAtlasSizes(state.maxTextureSize).find((option) => option.key === state.atlasKey);
  if (output === undefined || atlas === undefined) return null;
  return {
    projectId,
    prompt: state.prompt,
    provider,
    modelId,
    resolutionKey,
    sizePx: output.sizePx,
    atlasSizePx: atlas.sizePx,
    quality: state.quality,
    describe,
    describeLevel: findCatalogModel(state.catalog, describe.provider, describe.modelId)?.enhancerLevel ?? null,
    enhancerImageMaxPx: sizes.enhancerImageMaxPx,
    materials,
    ...(state.replaceCurrentMasks ? { replaceCurrent: true } : {}),
    ...(resume === undefined ? {} : { resume }),
  };
}

/**
 * mask-generation R1-R3, R11, R13: the panel's Generate masks / Retry. Runs one mask run with the panel's fields, drives the panel around the run and
 * writes the run's log row. Returns what Retry needs after a failure, otherwise null.
 */
export async function runMaskAction(projectId: string, deps: MaskActionDeps): Promise<RetryMaskState | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  if (state.channel !== 'metal-rough') return resume ?? null;
  const availability = describeGenerateAvailability(state);
  if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  const inputs = buildMaskInputs(projectId, state, await deps.loadImageSizes(), deps.materials, resume?.checkpoint);
  if (inputs === null || panel.getState().status === 'running') return resume ?? null;

  const model = findCatalogModel(state.catalog, state.provider, state.modelId);
  const logId = resume !== undefined && log.resume(resume.logId)
    ? resume.logId
    : log.begin({ projectId, modelLabel: model?.displayName ?? inputs.modelId, prompt: resume?.checkpoint.used?.prompt ?? state.prompt, startedAt: deps.now(), masks: true });
  const previews: Promise<void>[] = [];
  let rowEnded = false; // a preview that finishes after the row ended is dropped
  const isLive = (): boolean => isCurrentRun() && !signal.aborted; // what arrives after Cancel, or from a replaced run, is kept nowhere
  const keepPicture = (picture: Blob, maxSide: number, keep: (preview: Blob) => void): void => {
    previews.push(makePreview(picture, maxSide).then((preview) => {
      if (!rowEnded && isLive()) keep(preview);
    }));
  };
  state.beginRun();
  let outcome: MaskOutcome;
  try {
    outcome = await run(inputs, {
      ...runDeps,
      signal,
      report: (step, fraction) => {
        if (isCurrentRun()) panel.getState().setStep(step, fraction);
      },
      onSheetCaptured: (sheet) => keepPicture(sheet, ATLAS_PREVIEW_SIDE, (preview) => log.setMaskSheet(logId, preview)),
      onComponents: (components) => {
        if (isLive()) log.setMaskComponents(logId, components.map((component) => ({ name: component.name, description: component.description, location: component.location, hex: component.hex })));
      },
      onAtlasCaptured: (atlasPng) => keepPicture(atlasPng, ATLAS_PREVIEW_SIDE, (preview) => log.setAtlas(logId, preview)),
      onImageReturned: (image) => keepPicture(image.blob, IMAGE_PREVIEW_SIDE, (preview) => log.setImage(logId, preview)),
    });
  } catch (error) {
    // an unexpected throw ends the row and shows the panel's failure; it does not reject, so the host's run state is always cleaned up
    await waitForPreviews(previews);
    rowEnded = true;
    const message = error instanceof Error ? error.message : 'The run failed unexpectedly.';
    log.finish(logId, 'failed', { message });
    if (isCurrentRun()) panel.getState().failRun({ category: 'engine', retryable: false, message });
    return null;
  }
  await waitForPreviews(previews);
  rowEnded = true;
  if (outcome.ok) log.finish(logId, 'done');
  else log.finish(logId, outcome.error.category === 'aborted' ? 'cancelled' : 'failed', outcome.error.category === 'aborted' ? undefined : describeRunError(outcome.error));

  if (!isCurrentRun()) {
    if (outcome.ok) outcome.value.session.dispose(); // the set stays saved; nobody is left to show it
    return null;
  }
  const after = panel.getState();
  if (outcome.ok) {
    after.clearRun();
    if (!enterGenerated(outcome.value.set, outcome.value.session)) after.setNotice(SAVED_NOT_OPENED);
    return null;
  }
  if (outcome.error.category === 'aborted') {
    after.clearRun();
    return null;
  }
  after.failRun(outcome.error);
  return { checkpoint: outcome.checkpoint, logId };
}

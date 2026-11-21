import type { StoreApi } from 'zustand';
import { buildNormalPrompt, describeGenerateAvailability, findCatalogModel, optionsForModel, type GenerateState, type RunLogActions } from '../../generation';
import type { PictureTarget } from '../../projects/ProjectStore';
import { describeRunError, IMAGE_PREVIEW_SIDE, waitForPreviews } from '../generateAction';
import { NORMAL_SAVED_NOT_APPLIED, type NormalOutcome, type NormalRunDeps, type NormalRunInputs, type runNormalGenerate } from './runNormalGenerate';

// What Retry needs: the run log row the failed run wrote. The call itself is simply made again (normal-map R11).
export interface RetryNormalState {
  logId: string;
}

export interface NormalActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runNormalGenerate;
  runDeps: Omit<NormalRunDeps, 'signal' | 'report' | 'onSourceRead' | 'onImageReturned' | 'onNormalMade'>;
  materials: PictureTarget[]; // every material of the shown model
  signal: AbortSignal;
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token): nothing more is written to the panel
  log: Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setImage' | 'setNormalMade' | 'finish'>;
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>;
  onPicturesChanged: () => void; // a picture was stored: the project's picture list is read again
  now: () => number; // ms since the epoch
  resume?: RetryNormalState;
}

// The panel's fields as the inputs of one run; null when the model or its output size cannot be found (the button would be disabled).
function buildNormalInputs(projectId: string, state: GenerateState, materials: PictureTarget[]): NormalRunInputs | null {
  const { provider, modelId, resolutionKey } = state;
  const model = findCatalogModel(state.catalog, provider, modelId);
  if (provider === null || modelId === null || resolutionKey === null || model === null) return null;
  const output = optionsForModel(model, state.maxTextureSize).resolutions.find((option) => option.key === resolutionKey);
  if (output === undefined) return null;
  return { projectId, detail: state.normalDetail, provider, modelId, resolutionKey, sizePx: output.sizePx, quality: state.quality, canvases: model.canvases, materials };
}

/**
 * normal-map R7-R12: the panel's Generate normal map / Retry. Runs one normal-map generation with the panel's fields, drives the panel around the run
 * and writes the run's log row. Returns what Retry needs after a failure, otherwise null.
 */
export async function runNormalAction(projectId: string, deps: NormalActionDeps): Promise<RetryNormalState | null> {
  const { panel, run, runDeps, signal, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  if (state.channel !== 'normal') return resume ?? null;
  const availability = describeGenerateAvailability(state);
  if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  const inputs = buildNormalInputs(projectId, state, deps.materials);
  if (inputs === null) return resume ?? null;

  const model = findCatalogModel(state.catalog, state.provider, state.modelId);
  const sent = { modelLabel: model?.displayName ?? inputs.modelId, prompt: buildNormalPrompt(inputs.detail), normal: { detail: inputs.detail, quality: inputs.quality } };
  const logId = resume !== undefined && log.resume(resume.logId, sent) ? resume.logId : log.begin({ projectId, startedAt: deps.now(), ...sent });
  const previews: Promise<void>[] = [];
  let rowEnded = false; // a preview that finishes after the row ended is dropped
  const isLive = (): boolean => isCurrentRun() && !signal.aborted; // what arrives after Cancel, or from a replaced run, is kept nowhere
  const keepPicture = (picture: Blob, keep: (preview: Blob) => void): void => {
    if (!isLive()) return;
    previews.push(makePreview(picture, IMAGE_PREVIEW_SIDE).then((preview) => {
      if (!rowEnded && isLive()) keep(preview);
    }));
  };
  state.beginRun();
  let outcome: NormalOutcome;
  try {
    outcome = await run(inputs, {
      ...runDeps,
      signal,
      report: (step, fraction) => {
        if (isCurrentRun()) panel.getState().setStep(step, fraction);
      },
      onSourceRead: (png) => keepPicture(png, (preview) => log.setAtlas(logId, preview)),
      onImageReturned: (image) => keepPicture(image.blob, (preview) => log.setImage(logId, preview)),
      onNormalMade: (png) => keepPicture(png, (preview) => log.setNormalMade(logId, preview)),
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

  if (outcome.ok) deps.onPicturesChanged(); // the picture is stored whether or not this project is still shown
  if (!isCurrentRun()) return null;
  const after = panel.getState();
  if (outcome.ok) {
    after.clearRun();
    if (!outcome.value.applied) after.setNotice(NORMAL_SAVED_NOT_APPLIED);
    return null;
  }
  if (outcome.error.category === 'aborted') {
    after.clearRun();
    return null;
  }
  after.failRun(outcome.error);
  return { logId };
}

import type { StoreApi } from 'zustand';
import { describeGenerateAvailability, findCatalogModel, type GenerateState, type RunError, type RunLogActions } from '../generation';
import type { ProjectionSession } from '../projection/engine';
import type { SavedSetRecord } from '../projects/records/savedSetRecord';
import { buildGenerateInputs, type ImageSizeCaps } from './buildGenerateInputs';
import type { GenerateCheckpoint, GenerateDeps, GenerateOutcome, runGenerate } from './generateFlow';

// What Retry needs: the failed run's checkpoint and the run log row that run wrote (generate R25).
export interface RetryState {
  checkpoint: GenerateCheckpoint;
  logId: string;
}

export interface GenerateActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runGenerate;
  runDeps: Omit<GenerateDeps, 'signal' | 'report' | 'onEnhancedPrompt' | 'onEnhancerSnapshot' | 'onAtlasCaptured' | 'onImageReturned'>;
  signal: AbortSignal;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token, not the project id): nothing more is written to the panel
  log: Pick<RunLogActions, 'begin' | 'resume' | 'setAtlas' | 'setEnhancedPrompt' | 'setImage' | 'finish'>;
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>; // makeImagePreview: the smaller picture a log row keeps
  loadImageSizes: () => Promise<ImageSizeCaps>; // the size caps saved on the Settings Models page (generate R29), read as the run starts
  resume?: RetryState; // Retry: what the failed run produced
}

// R24: the longest side a log row keeps of the image and of the atlas.
export const IMAGE_PREVIEW_SIDE = 1024;
const ATLAS_PREVIEW_SIDE = 2048;

export const SAVED_NOT_OPENED = 'The set is saved. Open it from the Projections tab.';

// Generate R19: what the user is told when required views did not fit in the atlas (engine R50); null when none were dropped.
function describeDroppedViews(droppedAuxIds: string[]): string | null {
  if (droppedAuxIds.length === 0) return null;
  const left = droppedAuxIds.length === 1 ? '1 requested view did not fit in the atlas and was left out.' : `${droppedAuxIds.length} requested views did not fit in the atlas and were left out.`;
  return `${left} Try a larger atlas size.`;
}

// R25: the row a run writes: the one a Retry continues, or a new one (also when that row was deleted or dropped meanwhile).
function openLogRow(projectId: string, state: GenerateState, deps: GenerateActionDeps, startedAt: number): string {
  const { log, resume } = deps;
  if (resume !== undefined && log.resume(resume.logId)) return resume.logId;
  const model = findCatalogModel(state.catalog, state.provider, state.modelId);
  return log.begin({ projectId, modelLabel: model?.displayName ?? state.modelId ?? '', prompt: resume?.checkpoint.used?.prompt ?? state.prompt, startedAt });
}

// R25: how long the end of a run waits for its previews; one that is slower is dropped.
const PREVIEW_WAIT_MS = 5000;

export async function waitForPreviews(previews: Promise<void>[]): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, PREVIEW_WAIT_MS);
  });
  await Promise.race([Promise.allSettled(previews), timeout]);
  clearTimeout(timer);
}

export const describeRunError = (error: RunError): { message: string; details?: string } => ({ message: error.message, ...(error.details === undefined ? {} : { details: error.details }) });

/**
 * Generate R19: the panel's onGenerate / onRetry. Runs R7 to R12 with the panel's fields, drives the panel around the run and writes the
 * run's log row (R25). Returns what Retry needs after a failure, otherwise null.
 */
export async function runGenerateAction(projectId: string, deps: GenerateActionDeps): Promise<RetryState | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  const availability = describeGenerateAvailability(state);
  if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  const inputs = buildGenerateInputs(projectId, state, await deps.loadImageSizes(), resume?.checkpoint);
  if (inputs === null || panel.getState().status === 'running') return resume ?? null; // R19: a second click while the sizes were being read starts nothing

  const logId = openLogRow(projectId, state, deps, runDeps.now().getTime());
  const previews: Promise<void>[] = [];
  let rowEnded = false; // a preview that finishes after the row ended is dropped
  const keepPreview = (image: Blob, maxSide: number, keep: (preview: Blob) => void): void => {
    previews.push(makePreview(image, maxSide).then((preview) => {
      if (!rowEnded) keep(preview);
    }));
  };
  state.beginRun();
  let outcome: GenerateOutcome;
  try {
    outcome = await run(inputs, {
      ...runDeps,
      signal,
      report: (step, fraction) => {
        if (isCurrentRun()) panel.getState().setStep(step, fraction);
      },
      onEnhancedPrompt: (text) => log.setEnhancedPrompt(logId, text),
      onEnhancerSnapshot: (snapshot) => {
        if (isCurrentRun()) panel.getState().setEnhancerSnapshot(snapshot); // R41: kept also when the run fails afterwards
      },
      onAtlasCaptured: (atlasPng) => keepPreview(atlasPng, ATLAS_PREVIEW_SIDE, (preview) => log.setAtlas(logId, preview)),
      onImageReturned: (image) => keepPreview(image.blob, IMAGE_PREVIEW_SIDE, (preview) => log.setImage(logId, preview)),
    });
  } catch (error) {
    // R25: an unexpected throw ends the row and shows the panel's failure; it does not reject, so the host's run state is always cleaned up
    await waitForPreviews(previews);
    rowEnded = true;
    const message = error instanceof Error ? error.message : 'The run failed unexpectedly.';
    log.finish(logId, 'failed', { message });
    if (isCurrentRun()) panel.getState().failRun({ category: 'engine', retryable: false, message });
    return null;
  }
  await waitForPreviews(previews);
  rowEnded = true; // so an old preview cannot land after the row has ended
  if (outcome.ok) log.finish(logId, 'done');
  else log.finish(logId, outcome.error.category === 'aborted' ? 'cancelled' : 'failed', outcome.error.category === 'aborted' ? undefined : describeRunError(outcome.error));

  if (!isCurrentRun()) {
    if (outcome.ok) outcome.value.session.dispose(); // the set stays saved; nobody is left to show it
    return null;
  }
  const after = panel.getState();
  if (outcome.ok) {
    after.clearRun();
    const sentences = [describeDroppedViews(outcome.value.droppedAuxIds)];
    if (!enterGenerated(outcome.value.set, outcome.value.session)) sentences.push(SAVED_NOT_OPENED);
    const notice = sentences.filter((sentence) => sentence !== null).join(' ');
    if (notice !== '') after.setNotice(notice);
    return null;
  }
  if (outcome.error.category === 'aborted') {
    after.clearRun();
    return null;
  }
  after.failRun(outcome.error);
  return { checkpoint: outcome.checkpoint, logId };
}

import type { StoreApi } from 'zustand';
import { countImages, describeGenerateAvailability, describeSheetCaption, type CustomPlanRecord, type GenerateState, type RunLogActions } from '../../generation';
import type { ProjectionSession } from '../../projection/engine';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { ImageSizeCaps } from '../buildGenerateInputs';
import { buildCustomGenerateInputs } from './buildCustomGenerateInputs';
import { IMAGE_PREVIEW_SIDE, waitForPreviews } from './collectRunPreviews';
import type { CustomCheckpoint, CustomGenerateDeps, CustomGenerateInputs, CustomOutcome } from './customTypes';
import { SAVED_NOT_OPENED } from './openGeneratedSet';
import type { runCustomGenerate } from './runCustomGenerate';
import { describeRunError } from './trackGenerationRun';

// What Retry and Keep without need: the failed run's checkpoint, the run log row it wrote and the images that failed (custom R18, R29).
export interface RetryCustomState {
  checkpoint: CustomCheckpoint;
  logId: string;
  failedSheets: number[];
}

export interface CustomActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runCustomGenerate;
  runDeps: Omit<CustomGenerateDeps, 'signal' | 'report' | 'onEnhancedPrompt' | 'onEnhancerSnapshot' | 'onSheetCaptured' | 'onSheetReturned'>;
  signal: AbortSignal;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token): nothing more is written to the panel
  log: Pick<RunLogActions, 'begin' | 'resume' | 'setEnhancedPrompt' | 'setSheetPicture' | 'finish'>;
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>;
  loadImageSizes: () => Promise<ImageSizeCaps>;
  resume?: RetryCustomState; // Retry or Keep without: what the failed run produced
  keepWithout?: boolean; // custom R29: build the set from the sheets that have an image and ask nothing more
}

const sheetLabelOf = (plan: CustomPlanRecord, index: number): string => {
  const core = plan.sheets[index];
  return core === undefined ? describeSheetCaption([], 'aux') : describeSheetCaption(core.cameras);
};

// Custom R25: the row a run writes: the one a Retry continues, or a new one (also when that row was deleted or dropped meanwhile).
function openLogRow(projectId: string, plan: CustomPlanRecord, prompt: string, deps: CustomActionDeps, startedAt: number): string {
  const { log, resume } = deps;
  if (resume !== undefined && log.resume(resume.logId)) return resume.logId;
  return log.begin({ projectId, modelLabel: `Custom (${countImages(plan)} images)`, prompt, startedAt });
}

/**
 * Custom R13-R20, R29: the panel's onGenerate / onRetry / Keep without in custom mode. Runs one custom generation with the panel's plan, drives the
 * panel around the run and writes the run's log row (custom R27). Returns what Retry and Keep without need after a failure, otherwise null.
 */
export async function runCustomAction(projectId: string, deps: CustomActionDeps): Promise<RetryCustomState | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  // A first start has a disabled button that shows the reason; Retry and Keep without are buttons of the failure block, so a refusal is said in a notice.
  const refuse = (reason: string): RetryCustomState | null => {
    if (resume !== undefined) state.setNotice(reason);
    return resume ?? null;
  };
  if (deps.keepWithout === true) {
    // R29: Keep without asks nothing from a provider, so only Custom mode and the failed run's checkpoint matter (not keys, enhancer or plan).
    if (state.mode !== 'custom') return refuse('Custom generation is off.');
    if (resume === undefined) return null;
  } else {
    const availability = describeGenerateAvailability(state);
    if (!availability.enabled || availability.action !== 'generate' || state.mode !== 'custom') return refuse(availability.reason ?? 'Custom generation is not available.');
  }
  const inputs: CustomGenerateInputs | null = buildCustomGenerateInputs(projectId, state, await deps.loadImageSizes(), resume?.checkpoint, deps.keepWithout);
  if (panel.getState().status === 'running') return resume ?? null; // R18: a second click while the sizes were being read starts nothing
  if (inputs === null) return refuse('Confirm a plan and choose an enhancer model first.');

  const plan = resume?.checkpoint.used?.plan ?? inputs.plan; // Retry runs with the plan the failed run used
  const logId = openLogRow(projectId, plan, resume?.checkpoint.used?.prompt ?? state.prompt, deps, runDeps.now().getTime());
  const previews: Promise<void>[] = [];
  let rowEnded = false; // a preview that finishes after the row ended is dropped
  // R18: what arrives after Cancel, or from a replaced run, is kept nowhere (the run log and the panel).
  const isLive = (): boolean => isCurrentRun() && !signal.aborted;
  const keepPicture = (index: number, kind: 'snapshot' | 'image', picture: Blob): void => {
    if (!isLive()) return;
    previews.push(makePreview(picture, IMAGE_PREVIEW_SIDE).then((preview) => {
      if (!rowEnded && isLive()) log.setSheetPicture(logId, { index, label: sheetLabelOf(plan, index) }, kind, preview);
    }));
  };
  state.beginRun();
  let outcome: CustomOutcome;
  try {
    outcome = await run(inputs, {
      ...runDeps,
      signal,
      report: (step, fraction) => {
        if (isCurrentRun()) panel.getState().setStep(step, fraction);
      },
      onEnhancedPrompt: (text) => {
        if (isLive()) log.setEnhancedPrompt(logId, text);
      },
      onEnhancerSnapshot: (snapshot) => {
        if (isLive()) panel.getState().setEnhancerSnapshot(snapshot); // generate R41: kept also when the run fails afterwards
      },
      onSheetCaptured: (index, png) => keepPicture(index, 'snapshot', png),
      onSheetReturned: (index, image) => keepPicture(index, 'image', image.blob),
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
  after.failRun(outcome.error, outcome.failedSheets);
  return { checkpoint: outcome.checkpoint, logId, failedSheets: outcome.failedSheets };
}

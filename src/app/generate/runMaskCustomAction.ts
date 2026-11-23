import type { StoreApi } from 'zustand';
import { describeGenerateAvailability, describeSheetCaption, findCatalogModel, pickEnhancerModel, type CustomPlanRecord, type GenerateState, type RunLogActions } from '../../generation';
import type { ProjectionSession } from '../../projection/engine';
import type { SourceMaterial } from './readAlbedoInForce';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { ImageSizeCaps } from '../buildGenerateInputs';
import { describeRunError, IMAGE_PREVIEW_SIDE, SAVED_NOT_OPENED, waitForPreviews } from '../generateAction';
import type { MaskCustomCheckpoint, MaskCustomDeps, MaskCustomInputs, MaskCustomOutcome, runMaskCustomGenerate } from './runMaskCustomGenerate';

// What Retry needs: the failed run's checkpoint and the run log row that run wrote (mask-generation R22).
export interface RetryMaskCustomState {
  checkpoint: MaskCustomCheckpoint;
  logId: string;
}

export interface MaskCustomActionDeps {
  panel: StoreApi<GenerateState>;
  run: typeof runMaskCustomGenerate;
  runDeps: Omit<MaskCustomDeps, 'signal' | 'report' | 'onSheetCaptured' | 'onSheetReturned' | 'onLabelledSheet' | 'onComponents'>;
  materials: SourceMaterial[]; // every material of the shown model: the source albedo is the picture in force on all of them
  signal: AbortSignal;
  enterGenerated: (set: SavedSetRecord, session: ProjectionSession) => boolean; // false: the host refused and disposed the session
  isCurrentRun: () => boolean; // false once the project was left (a per-visit token): nothing more is written to the panel
  log: Pick<RunLogActions, 'begin' | 'resume' | 'setSheetPicture' | 'setMaskSheet' | 'setMaskComponents' | 'finish'>;
  makePreview: (image: Blob, maxSide: number) => Promise<Blob>;
  loadImageSizes: () => Promise<ImageSizeCaps>;
  now: () => number; // ms since the epoch
  resume?: RetryMaskCustomState;
}

const ATLAS_PREVIEW_SIDE = 2048;

// mask-generation R21: the panel's confirmed plan and describe model as the inputs of one custom mask run; null without a plan or a describe model.
function buildMaskCustomInputs(projectId: string, state: GenerateState, sizes: ImageSizeCaps, materials: SourceMaterial[], resume?: MaskCustomCheckpoint): MaskCustomInputs | null {
  const describe = pickEnhancerModel(state);
  if (state.customPlan === null || describe === null) return null;
  return {
    projectId,
    prompt: state.prompt,
    plan: state.customPlan,
    describe,
    describeLevel: findCatalogModel(state.catalog, describe.provider, describe.modelId)?.enhancerLevel ?? null,
    enhancerImageMaxPx: sizes.enhancerImageMaxPx,
    materials,
    ...(state.replaceCurrentMasks ? { replaceCurrent: true } : {}),
    ...(resume === undefined ? {} : { resume }),
  };
}

const sheetLabelOf = (plan: CustomPlanRecord, index: number): string => describeSheetCaption(plan.sheets[index]?.cameras ?? []);

/**
 * mask-generation R17-R22: the panel's Generate masks / Retry in custom mode. Runs one custom mask run with the panel's plan, drives the panel around the
 * run and writes the run's log row. Returns what Retry needs after a failure, otherwise null. A failure shows no Keep without: a mask set is whole or not at all.
 */
export async function runMaskCustomAction(projectId: string, deps: MaskCustomActionDeps): Promise<RetryMaskCustomState | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  if (state.channel !== 'metal-rough' || state.mode !== 'custom') return resume ?? null;
  const availability = describeGenerateAvailability(state);
  if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  const inputs = buildMaskCustomInputs(projectId, state, await deps.loadImageSizes(), deps.materials, resume?.checkpoint);
  if (inputs === null || panel.getState().status === 'running') return resume ?? null;

  const plan = resume?.checkpoint.used?.plan ?? inputs.plan; // Retry runs with the plan the failed run used
  const prompt = resume?.checkpoint.used?.prompt ?? state.prompt;
  const logId = resume !== undefined && log.resume(resume.logId)
    ? resume.logId
    : log.begin({ projectId, modelLabel: `Custom (${plan.sheets.length} images)`, prompt, startedAt: deps.now(), masks: true });
  const previews: Promise<void>[] = [];
  let rowEnded = false; // a preview that finishes after the row ended is dropped
  const isLive = (): boolean => isCurrentRun() && !signal.aborted; // what arrives after Cancel, or from a replaced run, is kept nowhere
  const keepPicture = (picture: Blob, maxSide: number, keep: (preview: Blob) => void): void => {
    if (!isLive()) return;
    previews.push(makePreview(picture, maxSide).then((preview) => {
      if (!rowEnded && isLive()) keep(preview);
    }));
  };
  const keepSheetPicture = (index: number, kind: 'snapshot' | 'image', picture: Blob): void =>
    keepPicture(picture, IMAGE_PREVIEW_SIDE, (preview) => log.setSheetPicture(logId, { index, label: sheetLabelOf(plan, index) }, kind, preview));
  state.beginRun();
  let outcome: MaskCustomOutcome;
  try {
    outcome = await run(inputs, {
      ...runDeps,
      signal,
      report: (step, fraction) => {
        if (isCurrentRun()) panel.getState().setStep(step, fraction);
      },
      onLabelledSheet: (sheet) => keepPicture(sheet, ATLAS_PREVIEW_SIDE, (preview) => log.setMaskSheet(logId, preview)),
      onComponents: (components) => {
        if (isLive()) log.setMaskComponents(logId, components.map((component) => ({ name: component.name, description: component.description, location: component.location, hex: component.hex })));
      },
      onSheetCaptured: (index, png) => keepSheetPicture(index, 'snapshot', png),
      onSheetReturned: (index, image) => keepSheetPicture(index, 'image', image.blob),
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
  after.failRun(outcome.error); // no failed sheets: the panel offers Retry only
  return { checkpoint: outcome.checkpoint, logId };
}

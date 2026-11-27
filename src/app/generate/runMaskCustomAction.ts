import type { StoreApi } from 'zustand';
import { describeGenerateAvailability, describeSheetCaption, findCatalogModel, pickEnhancerModel, type CustomPlanRecord, type GenerateState, type RunLogActions } from '../../generation';
import type { ProjectionSession } from '../../projection/engine';
import type { SourceMaterial } from './readAlbedoInForce';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import type { ImageSizeCaps } from '../buildGenerateInputs';
import { IMAGE_PREVIEW_SIDE, waitForPreviews } from './collectRunPreviews';
import { SAVED_NOT_OPENED } from './openGeneratedSet';
import type { MaskCustomCheckpoint, MaskCustomDeps, MaskCustomInputs, MaskCustomOutcome, runMaskCustomGenerate } from './runMaskCustomGenerate';
import { describeRunError } from './trackGenerationRun';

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
  keepWithout?: boolean; // mask-generation R22: build the set from the sheets that came back and ask nothing more
}

const ATLAS_PREVIEW_SIDE = 2048;

// mask-generation R21: the panel's confirmed plan and describe model as the inputs of one custom mask run; null without a plan or a describe model.
function buildMaskCustomInputs(projectId: string, state: GenerateState, sizes: ImageSizeCaps, materials: SourceMaterial[], resume?: MaskCustomCheckpoint, keepWithout?: boolean): MaskCustomInputs | null {
  // R22: Keep without runs on the failed run's plan and on the model that described, so a removed key, plan or describe model do not stop it.
  const keeping = keepWithout === true;
  const describe = keeping ? (resume?.describedBy ?? null) : pickEnhancerModel(state);
  const plan = keeping ? (resume?.used?.plan ?? null) : state.customPlan;
  if (plan === null || describe === null) return null;
  return {
    projectId,
    prompt: state.prompt,
    plan,
    describe,
    describeLevel: findCatalogModel(state.catalog, describe.provider, describe.modelId)?.enhancerLevel ?? null,
    enhancerImageMaxPx: sizes.enhancerImageMaxPx,
    materials,
    ...(state.replaceCurrentMasks ? { replaceCurrent: true } : {}),
    ...(resume === undefined ? {} : { resume }),
    ...(keeping ? { keepWithout: true } : {}),
  };
}

// R22: Keep without is offered only when an image came back (the same test keepCustomSet uses to write one).
const hasKeepableSheet = (checkpoint: MaskCustomCheckpoint): boolean => checkpoint.sheets.some((sheet) => sheet?.image !== undefined && sheet.captured !== undefined);

const sheetLabelOf = (plan: CustomPlanRecord, index: number): string => describeSheetCaption(plan.sheets[index]?.cameras ?? []);

/**
 * mask-generation R17-R22: the panel's Generate masks / Retry in custom mode. Runs one custom mask run with the panel's plan, drives the panel around the
 * run and writes the run's log row. Returns what Retry and Keep without need after a failure, otherwise null. A failure offers Keep without when an image came back (R22).
 */
export async function runMaskCustomAction(projectId: string, deps: MaskCustomActionDeps): Promise<RetryMaskCustomState | null> {
  const { panel, run, runDeps, signal, enterGenerated, isCurrentRun, resume, log, makePreview } = deps;
  const state = panel.getState();
  // A first start has a disabled button that shows the reason; Retry and Keep without are buttons of the failure block, so a refusal is said in a notice.
  const refuse = (reason: string): RetryMaskCustomState | null => {
    if (resume !== undefined && deps.keepWithout === true) state.setNotice(reason);
    return resume ?? null;
  };
  if (deps.keepWithout === true) {
    // R22: Keep without asks nothing from a provider, so only Custom mode of the metal-roughness channel and the failed run's checkpoint matter (not keys, describe model or plan).
    if (state.channel !== 'metal-rough' || state.mode !== 'custom') return refuse('Custom generation is off.');
    if (resume === undefined) return null;
  } else {
    if (state.channel !== 'metal-rough' || state.mode !== 'custom') return resume ?? null;
    const availability = describeGenerateAvailability(state);
    if (!availability.enabled || availability.action !== 'generate') return resume ?? null;
  }
  const inputs = buildMaskCustomInputs(projectId, state, await deps.loadImageSizes(), deps.materials, resume?.checkpoint, deps.keepWithout);
  if (panel.getState().status === 'running') return resume ?? null;
  if (inputs === null) return deps.keepWithout === true ? refuse('The failed run cannot be kept: its description is missing.') : (resume ?? null);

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
  after.failRun(outcome.error, hasKeepableSheet(outcome.checkpoint) ? outcome.failedSheets : []); // R22: the failed sheets make the panel offer Keep without, once an image came back
  return { checkpoint: outcome.checkpoint, logId };
}

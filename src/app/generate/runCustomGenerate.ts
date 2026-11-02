import { CUSTOM_OVERVIEW_SIZE_PX, type RunError, type RunStep } from '../../generation';
import { buildSnapshotOptions } from '../captureViews';
import { runErrorFromKey } from '../generateRunErrors';
import { captureJob, captureOverview, gatherMeasurements } from './captureCustomSheets';
import type { CustomCheckpoint, CustomGenerateDeps, CustomGenerateInputs, CustomOutcome, RunMeasurements, SheetJob } from './customTypes';
import { enhanceFromImage } from './enhanceFromImage';
import { generateOneSheet, type SheetCallContext, type SheetOutcome } from './generateOneSheet';
import { keepCustomSet } from './keepCustomSet';
import { planSheetJobs } from './planSheetJobs';
import { runSheetsTogether } from './runSheetsTogether';
import { scaleReferences } from './scaleReferences';

const CANCELLED: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };
const MEASURE_SHARE = 0.2; // of the capture bar: choosing the cameras and measuring the silhouettes

const hasImage = (checkpoint: CustomCheckpoint, job: SheetJob): boolean => checkpoint.sheets[job.index]?.image !== undefined;

// Custom R13-R20, R29: one Generate (custom) run. Steps: capture every sheet, enhance once on the overview, generate the lead and then every
// other sheet at once, then keep the set. A failure ends the run with no set kept and the checkpoint of what was produced (Retry passes it
// back as `resume`: finished sheets are not asked again); `keepWithout` builds the set from the sheets that have an image.
export async function runCustomGenerate(given: CustomGenerateInputs, deps: CustomGenerateDeps): Promise<CustomOutcome> {
  const checkpoint: CustomCheckpoint = { ...given.resume, sheets: [...(given.resume?.sheets ?? [])] };
  checkpoint.used ??= { plan: given.plan, prompt: given.prompt, channel: given.channel, atlasRender: given.atlasRender, tileBorder: given.tileBorder, references: given.references, enhancerImageMaxPx: given.enhancerImageMaxPx, referenceImageMaxPx: given.referenceImageMaxPx };
  const inputs: CustomGenerateInputs = { ...given, ...checkpoint.used };
  let step: RunStep = 'capture';
  const stop = (error: RunError, failedSheets: number[] = []): CustomOutcome => ({ ok: false, error, step, failedSheets, checkpoint: { ...checkpoint, sheets: checkpoint.sheets.map((sheet) => ({ ...sheet })) } });
  const begin = (next: RunStep): RunError | null => {
    step = next;
    if (deps.signal.aborted) return CANCELLED;
    deps.report(next, 0);
    return null;
  };
  const hooks = (share: number, from = 0) => ({ signal: deps.signal, onProgress: (update: { fraction: number }) => deps.report('capture', from + update.fraction * share) });

  const sheetCount = inputs.plan.sheets.length + (inputs.plan.aux === null ? 0 : 1);
  const nothingToAsk = checkpoint.enhancedPrompt !== undefined && checkpoint.sheets.length === sheetCount && checkpoint.sheets.every((sheet) => sheet.image !== undefined);
  if (inputs.keepWithout !== true && !nothingToAsk) {
    const unlocked = await deps.keys.ensureUnlocked();
    if (!unlocked.ok) return stop(runErrorFromKey(unlocked.error));
  }

  // Capture: the measurements once, then every sheet that has no snapshot yet.
  const interrupted = begin('capture');
  if (interrupted) return stop(interrupted);
  if (checkpoint.selection === undefined || checkpoint.trims === undefined) {
    const measured = gatherMeasurements(inputs.plan, deps, hooks(MEASURE_SHARE));
    if (!measured.ok) return stop(measured.error);
    checkpoint.selection = measured.value.selection;
    checkpoint.trims = measured.value.trims;
  }
  const measurements: RunMeasurements = { selection: checkpoint.selection, trims: checkpoint.trims };
  const planned = planSheetJobs(inputs.plan, measurements, { engine: deps.engine, listCanvases: deps.models.listCanvases, maxRenderPx: deps.renderer.capabilities.maxTextureSize }); // R12
  if (!planned.ok) return stop(planned.error);
  const jobs = planned.value;
  const snapshotOptions = buildSnapshotOptions(inputs.atlasRender, inputs.tileBorder, deps.snapshotLook); // R37, R40
  for (const [position, job] of jobs.entries()) {
    const progress = (checkpoint.sheets[job.index] ??= {});
    if (progress.captured === undefined) {
      const captured = await captureJob(job, measurements, snapshotOptions, deps, hooks(1 - MEASURE_SHARE, MEASURE_SHARE + ((1 - MEASURE_SHARE) * position) / jobs.length));
      if (!captured.ok) return stop(captured.error);
      if (deps.signal.aborted) return stop(CANCELLED); // R18: nothing is written to the checkpoint or reported once Cancel was pressed
      progress.captured = captured.value;
    }
    deps.onSheetCaptured(job.index, progress.captured.png);
  }

  // Enhance once, on one overview of the assigned perspectives (R15). Keep without never asks a model: it needs the prompt already in the checkpoint.
  if (checkpoint.enhancedPrompt !== undefined) deps.onEnhancedPrompt(checkpoint.enhancedPrompt);
  else if (inputs.keepWithout === true || inputs.enhancer === null) {
    return stop({ category: 'engine', retryable: false, message: inputs.keepWithout === true ? 'The description of the failed run is missing, so nothing can be kept.' : 'Choose an enhancer model first.' });
  } else {
    const refused = begin('enhance');
    if (refused) return stop(refused);
    const overview = await captureOverview(inputs.plan, measurements, snapshotOptions, deps, hooks(1));
    if (!overview.ok) return stop(overview.error);
    const answer = await enhanceFromImage(overview.value, { ...inputs, enhancer: inputs.enhancer, atlasSizePx: CUSTOM_OVERVIEW_SIZE_PX, scope: 'object', overviewCameras: inputs.plan.sheets.flatMap((sheet) => sheet.cameras) }, deps);
    if (!answer.ok) return stop(answer.error);
    if (deps.signal.aborted) return stop(CANCELLED);
    checkpoint.enhancedPrompt = answer.value;
  }
  if (deps.signal.aborted) return stop(CANCELLED);
  const enhancedPrompt = checkpoint.enhancedPrompt;

  if (inputs.keepWithout === true) {
    const lead = jobs[0];
    if (lead === undefined || !hasImage(checkpoint, lead)) return stop({ category: 'engine', retryable: false, message: 'The first image is missing, so nothing can be kept.' }, [0]);
  } else {
    const refused = begin('generate');
    if (refused) return stop(refused);
    const failed = await generateSheets(jobs, inputs, enhancedPrompt, checkpoint, deps);
    if (failed !== null) {
      step = failed.step;
      return stop(failed.error, failed.sheets);
    }
  }

  const refusedKeep = begin('validate');
  if (refusedKeep) return stop(refusedKeep);
  const kept = await keepCustomSet({ projectId: inputs.projectId, prompt: inputs.prompt, enhancedPrompt, jobs, progress: checkpoint.sheets, measurements }, deps);
  if (!kept.ok) return stop(kept.error, inputs.keepWithout === true ? jobs.filter((job) => !hasImage(checkpoint, job)).map((job) => job.index) : []); // R29: Keep without stays offered
  return { ok: true, value: { set: kept.value.set, session: kept.value.session, enhancedPrompt } };
}

interface SheetsFailure {
  error: RunError;
  step: RunStep;
  sheets: number[];
}

// R13, R16, R18: the lead first with the user's references, then every other sheet at once with the lead's image as the only reference.
async function generateSheets(jobs: SheetJob[], inputs: CustomGenerateInputs, description: string, checkpoint: CustomCheckpoint, deps: CustomGenerateDeps): Promise<SheetsFailure | null> {
  const [lead, ...followers] = jobs as [SheetJob, ...SheetJob[]];
  const base = { description, channel: inputs.channel, atlasRender: inputs.atlasRender };
  const reportFinished = () => deps.report('generate', jobs.filter((job) => hasImage(checkpoint, job)).length / jobs.length);

  if (!hasImage(checkpoint, lead)) {
    const references = await scaleReferences(inputs.references, inputs.referenceImageMaxPx, deps.scaleImage);
    if (!references.ok) return { error: { category: 'engine', retryable: true, message: 'A reference image could not be resized.', details: references.error }, step: 'generate', sheets: [0] };
    const outcome = await generateOneSheet(lead, checkpoint.sheets[lead.index]!, { ...base, references: references.value, leadCameras: null }, deps);
    if (!outcome.ok) return { error: outcome.error, step: outcome.step, sheets: [lead.index] };
    reportFinished();
  }

  const leadImage = checkpoint.sheets[lead.index]!.image!.blob;
  const pending = followers.filter((job) => !hasImage(checkpoint, job));
  // R13: the lead's image is a reference like the user's, so it is scaled to the reference size once for all the other sheets.
  const leadReference = pending.length === 0 ? { ok: true as const, value: [leadImage] } : await scaleReferences([leadImage], inputs.referenceImageMaxPx, deps.scaleImage);
  if (deps.signal.aborted) return { error: CANCELLED, step: 'generate', sheets: pending.map((job) => job.index) };
  if (!leadReference.ok) return { error: { category: 'engine', retryable: true, message: 'The first image could not be resized for the other images.', details: leadReference.error }, step: 'generate', sheets: pending.map((job) => job.index) };
  const context: SheetCallContext = { ...base, references: leadReference.value, leadCameras: lead.cameras };
  const tasks = pending.map((job) => async (): Promise<SheetOutcome> => {
    const outcome = await generateOneSheet(job, checkpoint.sheets[job.index]!, context, deps);
    if (outcome.ok) reportFinished();
    return outcome;
  });
  const settled = await runSheetsTogether(tasks, deps.signal);

  const failures = settled.flatMap((result, position): SheetsFailure[] => {
    const job = pending[position]!;
    if (result.status === 'done') return result.value.ok ? [] : [{ error: result.value.error, step: result.value.step, sheets: [job.index] }];
    if (result.status === 'skipped') return [{ error: CANCELLED, step: 'generate', sheets: [job.index] }];
    const details = result.error instanceof Error ? result.error.message : String(result.error);
    return [{ error: { category: 'engine', retryable: true, message: `Image ${job.index + 1}: the request could not be made.`, details }, step: 'generate', sheets: [job.index] }];
  });
  if (deps.signal.aborted) return { error: CANCELLED, step: 'generate', sheets: failures.flatMap((failure) => failure.sheets) };
  if (failures.length === 0) return null;
  // R18: Retry is offered when any failed sheet can be asked again; the other failures stay in the details.
  const shown = failures.find((failure) => failure.error.retryable) ?? failures[0]!;
  const details = failures.length === 1 ? shown.error.details : failures.map((failure) => failure.error.message).join('\n');
  return { error: details === undefined ? shown.error : { ...shown.error, details }, step: shown.step, sheets: failures.flatMap((failure) => failure.sheets) };
}

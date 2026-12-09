import { listPlanCameras, type CustomPlanRecord, type EnhancerChoice, type PlanCameraName, type RunError, type RunStep } from '../../generation';
import { buildMaskDecomposition } from '../../generation/masks/maskPrompts';
import { paletteFor, type Component } from '../../materialMasks';
import { DEFAULT_SELECTION_OPTIONS, SHEET_LABELS } from '../../projection/engine';
import type { captureLabelledSheet, FractionRect, ProjectionSession, SelectionResult } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { AlbedoReaders, SourceMaterial } from './readAlbedoInForce';
import type { SavedSetRecord } from '../../projects/records/savedSetRecord';
import { logGenerateText } from '../logGenerateText';
import { runErrorCancelled, runErrorFromEngine, runErrorFromKey } from '../generateRunErrors';
import { buildMaskPlan } from './buildMaskSetRecord';
import { captureJob, gatherMeasurements } from './captureCustomSheets';
import { maskSnapshotOptions } from './captureMaskViews';
import { collectSheetFailures } from './collectSheetFailures';
import type { CustomGenerateDeps, RunMeasurements, SheetJob, SheetProgress } from './customTypes';
import { generateOneSheet } from './generateOneSheet';
import { keepCustomSet } from './keepCustomSet';
import { planSheetJobs } from './planSheetJobs';
import { describeMaterials } from './describeMaterials';
import { readSourceAlbedo } from './readSourceAlbedo';
import { runSheetsTogether } from './runSheetsTogether';
import { startMaskMatching, type MaskMatching, type MaskMatchingDeps } from './startMaskMatching';

const MEASURE_SHARE = 0.2; // of the capture bar: choosing the cameras and measuring the silhouettes

export interface MaskCustomInputs {
  projectId: string;
  prompt: string; // "Describe the materials (optional)": appended to the describe request, never sent to the image model
  plan: CustomPlanRecord; // the aux sheet, if any, is ignored (mask-generation R20)
  describe: EnhancerChoice;
  describeLevel: string | null;
  enhancerImageMaxPx: number;
  materials: SourceMaterial[];
  replaceCurrent?: boolean; // mask-mode R25: written into the set's plan
  resume?: MaskCustomCheckpoint;
  keepWithout?: boolean; // mask-generation R22: with `resume`, build the set from the sheets that came back and ask no model again
}

// What a failed run produced so far; Retry passes it back so no step is repeated (mask-generation R22).
export interface MaskCustomCheckpoint {
  used?: Pick<MaskCustomInputs, 'plan' | 'prompt' | 'enhancerImageMaxPx'>;
  selection?: SelectionResult;
  trims?: FractionRect[];
  labelledSheet?: Blob;
  components?: Component[];
  componentIds?: string[]; // mask-generation R24: one per component, kept with them
  describedBy?: EnhancerChoice; // the model that described the materials: Keep without records it, so it needs no describe model of its own (R22)
  sheets: SheetProgress[];
}

export type MaskCustomDeps = Pick<CustomGenerateDeps, 'renderer' | 'model' | 'models' | 'createImageGenerator' | 'createPromptEnhancer' | 'keys' | 'decodeImage' | 'waitForPaint' | 'report' | 'onSheetCaptured' | 'onSheetReturned' | 'signal' | 'newId' | 'now'> & {
  engine: CustomGenerateDeps['engine'] & { captureLabelledSheet: typeof captureLabelledSheet };
  store: CustomGenerateDeps['store'] & Pick<ProjectStore, 'loadProject' | 'readBlob' | 'saveMaskMatches'>;
  ensureMasksPackage: () => Promise<void>; // mask-generation R5: asked before the first paid call; never rejects
  readModelAlbedo?: AlbedoReaders['readModelAlbedo']; // the model's own albedo of a material, when no picture overrides it (textures R25)
  matching: MaskMatchingDeps;
  onLabelledSheet: (sheetPng: Blob) => void; // the labelled sheet, once captured (also after a Retry that reuses it)
  onComponents: (components: ReadonlyArray<Component & { hex: string }>) => void;
};

export type MaskCustomOutcome =
  | { ok: true; value: { set: SavedSetRecord; session: ProjectionSession } }
  | { ok: false; error: RunError; step: RunStep; checkpoint: MaskCustomCheckpoint; failedSheets: number[] };

/**
 * mask-generation R17-R22: one custom mask run. Steps: key unlock, the masks package question, capture (every sheet unlit from the albedo, and the labelled sheet),
 * describe once, matching in the background, one decomposition call per sheet all at once, then keep the set. A failure or Cancel saves nothing and returns the
 * checkpoint (Retry asks again only for the sheets without a validated image).
 */
export async function runMaskCustomGenerate(given: MaskCustomInputs, deps: MaskCustomDeps): Promise<MaskCustomOutcome> {
  const checkpoint: MaskCustomCheckpoint = { ...given.resume, sheets: [...(given.resume?.sheets ?? [])] };
  checkpoint.used ??= { plan: given.plan, prompt: given.prompt, enhancerImageMaxPx: given.enhancerImageMaxPx };
  const inputs: MaskCustomInputs = { ...given, ...checkpoint.used };
  const plan: CustomPlanRecord = { ...inputs.plan, aux: null }; // R20
  let step: RunStep = 'capture';
  let matching: MaskMatching | null = null;
  const stop = (error: RunError, failedSheets: number[] = []): MaskCustomOutcome => {
    matching?.cancel(); // nothing is kept, so a result that arrives later is written nowhere
    return { ok: false, error, step, failedSheets, checkpoint: { ...checkpoint, sheets: checkpoint.sheets.map((sheet) => ({ ...sheet })) } };
  };
  const begin = (next: RunStep): RunError | null => {
    step = next;
    if (deps.signal.aborted) return runErrorCancelled();
    deps.report(next, 0);
    return null;
  };

  const interrupted = begin('capture');
  if (interrupted) return stop(interrupted);
  const source = await readSourceAlbedo(inputs, deps);
  if (!source.ok) return stop(source.error);
  if (inputs.keepWithout === true && checkpoint.components === undefined) return stop({ category: 'engine', retryable: false, message: 'The description of the failed run is missing, so nothing can be kept.' });
  if (inputs.keepWithout !== true) {
    const unlocked = await deps.keys.ensureUnlocked(); // R22: Keep without asks nothing from a provider, so it does not unlock the vault
    if (!unlocked.ok) return stop(runErrorFromKey(unlocked.error));
  }
  if (checkpoint.components === undefined) await deps.ensureMasksPackage();

  const captured = await captureViews(inputs, plan, source.value.blob, checkpoint, deps);
  if (!captured.ok) return stop(captured.error);
  const { jobs, measurements } = captured.value;
  deps.onLabelledSheet(checkpoint.labelledSheet!);

  if (checkpoint.components === undefined) {
    const refused = begin('describe');
    if (refused) return stop(refused);
    const failed = await describeMaterials(inputs, deps, checkpoint.labelledSheet!, checkpoint, () => crypto.randomUUID());
    if (failed) return stop(failed.error);
    checkpoint.describedBy = inputs.describe;
  }
  const components = checkpoint.components!;
  deps.onComponents(components.map((component, index) => ({ ...component, hex: paletteFor(components.length)[index]!.hex })));
  matching = startMaskMatching(components, deps.matching); // R12: in the background, never awaited here

  const hasImage = (job: SheetJob): boolean => checkpoint.sheets[job.index]?.image !== undefined && checkpoint.sheets[job.index]?.captured !== undefined; // what keepCustomSet writes
  if (inputs.keepWithout === true) {
    if (!jobs.some(hasImage)) return stop({ category: 'engine', retryable: false, message: 'No image came back, so nothing can be kept.' }); // R22: nothing to keep
  } else {
    const refused = begin('generate');
    if (refused) return stop(refused);
    const failure = await generateSheets(jobs, listPlanCameras(plan), components, checkpoint, deps);
    if (failure !== null) {
      step = failure.step;
      return stop(failure.error, failure.sheets);
    }
  }

  const finishing = begin('validate');
  if (finishing) return stop(finishing);
  const kept = await keepSheets({ ...inputs, describe: checkpoint.describedBy ?? inputs.describe }, source.value, components, matching, jobs, measurements, checkpoint, deps);
  return kept.ok ? kept : stop(kept.error, inputs.keepWithout === true ? jobs.filter((job) => !hasImage(job)).map((job) => job.index) : []); // R22: Keep without stays offered
}

type CaptureOutcome = { ok: true; value: { jobs: SheetJob[]; measurements: RunMeasurements } } | { ok: false; error: RunError };

// R19: the cameras and silhouettes once, every sheet that has no snapshot yet drawn unlit from the albedo, and (until the components are known) the labelled sheet of all six core views.
async function captureViews(inputs: MaskCustomInputs, plan: CustomPlanRecord, albedoBlob: Blob, checkpoint: MaskCustomCheckpoint, deps: MaskCustomDeps): Promise<CaptureOutcome> {
  const hooks = (share: number, from = 0) => ({ signal: deps.signal, onProgress: (update: { fraction: number }) => deps.report('capture', from + update.fraction * share) });
  if (checkpoint.selection === undefined || checkpoint.trims === undefined) {
    const measured = gatherMeasurements(plan, deps, hooks(MEASURE_SHARE));
    if (!measured.ok) return measured;
    checkpoint.selection = measured.value.selection;
    checkpoint.trims = measured.value.trims;
  }
  const measurements: RunMeasurements = { selection: checkpoint.selection, trims: checkpoint.trims };
  const planned = planSheetJobs(plan, measurements, { engine: deps.engine, listCanvases: deps.models.listCanvases, maxRenderPx: deps.renderer.capabilities.maxTextureSize });
  if (!planned.ok) return planned;
  const jobs = planned.value;

  const needsSheet = checkpoint.components === undefined && checkpoint.labelledSheet === undefined;
  const pending = jobs.filter((job) => checkpoint.sheets[job.index]?.captured === undefined);
  if (pending.length > 0 || needsSheet) {
    let albedo: ImageBitmap;
    try {
      albedo = await deps.decodeImage(albedoBlob);
    } catch (problem) {
      return { ok: false, error: { category: 'engine', retryable: false, message: 'The albedo picture could not be read.', details: problem instanceof Error ? problem.message : String(problem) } };
    }
    try {
      const options = maskSnapshotOptions(albedo);
      for (const [position, job] of pending.entries()) {
        const done = await captureJob(job, measurements, options, deps, hooks(1 - MEASURE_SHARE, MEASURE_SHARE + ((1 - MEASURE_SHARE) * position) / pending.length));
        if (!done.ok) return done;
        if (deps.signal.aborted) return { ok: false, error: runErrorCancelled() }; // nothing is written to the checkpoint or reported once Cancel was pressed
        (checkpoint.sheets[job.index] ??= {}).captured = done.value;
      }
      if (needsSheet) {
        // custom-cameras R22: the describe model's sheet shows the canonical six, also when the plan has its own cameras.
        const described = plan.userCameras ? deps.engine.chooseCameras(deps.renderer, deps.model, { ...DEFAULT_SELECTION_OPTIONS, stopRule: 'count', count: 0, maxAux: 0 }, { signal: deps.signal }) : { ok: true as const, value: measurements.selection };
        if (!described.ok) return { ok: false, error: runErrorFromEngine(described.error) };
        const cameras = described.value.cameras.slice(0, SHEET_LABELS.length);
        const sheet = await deps.engine.captureLabelledSheet(deps.renderer, deps.model, albedo, cameras, SHEET_LABELS, { maxSidePx: inputs.enhancerImageMaxPx }, { signal: deps.signal });
        if (!sheet.ok) return { ok: false, error: runErrorFromEngine(sheet.error) };
        checkpoint.labelledSheet = sheet.value;
      }
    } finally {
      albedo.close();
    }
  }
  for (const job of jobs) deps.onSheetCaptured(job.index, checkpoint.sheets[job.index]!.captured!.png);
  deps.report('capture', 1);
  return { ok: true, value: { jobs, measurements } };
}

// R21: every sheet without a validated image is asked at once with the decomposition prompt, its snapshot as image 1 and no reference.
async function generateSheets(jobs: SheetJob[], names: readonly PlanCameraName[], components: ReadonlyArray<Component>, checkpoint: MaskCustomCheckpoint, deps: MaskCustomDeps): Promise<ReturnType<typeof collectSheetFailures>> {
  const prompt = buildMaskDecomposition(components);
  logGenerateText('[generate] mask decomposition prompt', prompt);
  const asked = jobs.filter((job) => checkpoint.sheets[job.index]!.image === undefined);
  const reportFinished = () => deps.report('generate', jobs.filter((job) => checkpoint.sheets[job.index]!.image !== undefined).length / jobs.length);
  reportFinished();
  const tasks = asked.map((job) => async () => {
    const outcome = await generateOneSheet(job, checkpoint.sheets[job.index]!, { description: '', channel: 'albedo', atlasRender: 'grey', references: [], leadCameras: null, prompt, names }, deps);
    if (outcome.ok) reportFinished();
    return outcome;
  });
  return collectSheetFailures(await runSheetsTogether(tasks, deps.signal), asked, deps.signal);
}

// R22: the set of the sheets, with the albedo as the underlay; matching is written when ready, also after the set is open (R12).
async function keepSheets(inputs: MaskCustomInputs, source: { id: string | null; blob: Blob }, components: ReadonlyArray<Component>, matching: MaskMatching, jobs: SheetJob[], measurements: RunMeasurements, checkpoint: MaskCustomCheckpoint, deps: MaskCustomDeps) {
  let underlay: ImageBitmap;
  try {
    underlay = await deps.decodeImage(source.blob);
  } catch (problem) {
    return { ok: false as const, error: { category: 'engine' as const, retryable: true, message: 'The albedo picture could not be read.', details: problem instanceof Error ? problem.message : String(problem) } };
  }
  const maskPlan = buildMaskPlan({ userPrompt: inputs.prompt, describeModelId: inputs.describe.modelId, components, matches: matching.ready(), albedoPictureId: source.id, ...(checkpoint.componentIds === undefined ? {} : { componentIds: checkpoint.componentIds }), ...(inputs.replaceCurrent === true ? { replaceCurrent: true } : {}) });
  const kept = await keepCustomSet({ projectId: inputs.projectId, prompt: maskPlan.userPrompt, jobs, progress: checkpoint.sheets, measurements, mask: { plan: maskPlan, underlay } }, deps);
  if (!kept.ok) {
    underlay.close(); // the session did not take it
    return kept;
  }
  if (maskPlan.matches === undefined) matching.attach(kept.value.set.id, deps.store.saveMaskMatches);
  return kept;
}

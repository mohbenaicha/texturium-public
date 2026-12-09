import { CORE_CAMERA_COUNT, type CustomPlanRecord, type RunError } from '../../generation';
import { addTileMargin, DEFAULT_SELECTION_OPTIONS } from '../../projection/engine';
import type { CapturedSheet, SelectionOptions, SnapshotOptions } from '../../projection/engine';
import { runErrorFromEngine } from '../generateRunErrors';
import type { CustomGenerateDeps, RunMeasurements, SheetJob } from './customTypes';

const OVERVIEW_SIDE_PX = 1024; // R15: the enhancer's picture

type Hooks = { signal: AbortSignal; onProgress: (update: { fraction: number }) => void };
type EngineDeps<Name extends keyof CustomGenerateDeps['engine']> = Pick<CustomGenerateDeps, 'renderer' | 'model'> & { engine: Pick<CustomGenerateDeps['engine'], Name> };
type Failure = { ok: false; error: RunError };
const engineMissing = (message: string): Failure => ({ ok: false, error: { category: 'engine', retryable: false, message } });

export const listAssignedCameras = (plan: CustomPlanRecord): number[] => plan.sheets.flatMap((sheet) => sheet.cameras).sort((a, b) => a - b);

// R10, custom-cameras R26: how many auxiliary views a selection takes: 10 to 20 for an aux sheet, none without one.
export function buildAuxSelection(withAux: boolean): Partial<SelectionOptions> {
  return withAux ? { maxAux: 20, minAux: 10 } : { stopRule: 'count', count: 0, maxAux: 0 };
}

// R10: the aux selection counts only the cameras that have an image.
// custom-cameras R20: a plan's own cameras stand in for the core views.
export function buildSelectionOptions(plan: CustomPlanRecord): SelectionOptions {
  return { ...DEFAULT_SELECTION_OPTIONS, ...(plan.userCameras ? { coreViews: plan.userCameras } : {}), enabledCores: listAssignedCameras(plan), ...buildAuxSelection(plan.aux !== null) };
}

// R9, R10: chooses the cameras and measures the six trimmed silhouettes, once per run.
export function gatherMeasurements(plan: CustomPlanRecord, deps: EngineDeps<'chooseCameras' | 'measureTrimRects'>, hooks: Hooks): { ok: true; value: RunMeasurements } | Failure {
  const selection = deps.engine.chooseCameras(deps.renderer, deps.model, buildSelectionOptions(plan), hooks);
  if (!selection.ok) return { ok: false, error: runErrorFromEngine(selection.error) };
  const trims = deps.engine.measureTrimRects(deps.renderer, deps.model.geometry, selection.value.cameras.slice(0, CORE_CAMERA_COUNT), hooks);
  if (!trims.ok) return { ok: false, error: runErrorFromEngine(trims.error) };
  return { ok: true, value: { selection: selection.value, trims: trims.value.map(addTileMargin) } }; // snapshot-orientation R5
}

function listJobCameras(job: SheetJob, measured: RunMeasurements) {
  const { cameras, selection } = measured.selection;
  if (job.kind === 'core') return job.cameras.map((camera) => cameras[camera]!);
  return selection.auxCameraIds.map((id) => cameras.find((camera) => camera.id === id)!);
}

export async function captureJob(job: SheetJob, measured: RunMeasurements, snapshotOptions: SnapshotOptions, deps: EngineDeps<'captureSheet'>, hooks: Hooks): Promise<{ ok: true; value: CapturedSheet } | Failure> {
  const captured = await deps.engine.captureSheet(deps.renderer, deps.model, { cameras: listJobCameras(job, measured), trims: job.trims, fit: job.fit, kind: job.kind, imageIndex: job.index }, hooks, snapshotOptions);
  return captured.ok ? captured : { ok: false, error: runErrorFromEngine(captured.error) };
}

// R15: the assigned perspectives packed into one square picture, drawn like any sheet, for the enhancer.
export async function captureOverview(plan: CustomPlanRecord, measured: RunMeasurements, snapshotOptions: SnapshotOptions, deps: EngineDeps<'captureSheet' | 'fitSheet'>, hooks: Hooks): Promise<{ ok: true; value: Blob } | Failure> {
  const assigned = listAssignedCameras(plan);
  const fit = deps.engine.fitSheet(assigned.map((camera) => measured.trims[camera]!), [{ width: OVERVIEW_SIDE_PX, height: OVERVIEW_SIDE_PX }], OVERVIEW_SIDE_PX);
  if (fit === null) return engineMissing('The views could not be packed into one picture for the prompt enhancer.');
  const overview: SheetJob = { index: 0, kind: 'core', settings: plan.sheets[0]!.settings, cameras: assigned, fit, trims: assigned.map((camera) => measured.trims[camera]!), expectedAspect: 1 };
  const captured = await captureJob(overview, measured, snapshotOptions, deps, hooks);
  return captured.ok ? { ok: true, value: captured.value.png } : captured;
}

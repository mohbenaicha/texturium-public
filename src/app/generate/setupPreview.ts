import type { WebGLRenderer } from 'three';
import { CORE_CAMERA_COUNT, type AtlasRender, type CustomPlanRecord, type RunError, type SheetPreview, type UserCameraRecord } from '../../generation';
import { addTileMargin, DEFAULT_SELECTION_OPTIONS } from '../../projection/engine';
import type { captureSnapshots, chooseCameras, LoadedModel, measureTrimRects, SnapshotLook } from '../../projection/engine';
import { buildSnapshotOptions } from '../captureViews';
import { runErrorFromEngine } from '../generateRunErrors';
import { buildAuxSelection } from './captureCustomSheets';
import { maskSnapshotOptions } from './captureMaskViews';
import type { RunMeasurements } from './customTypes';
import { planSheetJobs, type PlanSheetJobsDeps } from './planSheetJobs';

const SNAPSHOT_SIDE_PX = 512; // the square frame; the overlay crops it to each silhouette's trim, so a narrow trim keeps enough pixels

type Hooks = { signal: AbortSignal; onProgress: (update: { fraction: number }) => void };

export interface SetupPreviewDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: { chooseCameras: typeof chooseCameras; measureTrimRects: typeof measureTrimRects; captureSnapshots: typeof captureSnapshots };
  snapshotLook: () => SnapshotLook;
}

export interface SetupPreview {
  snapshots: Blob[]; // the six core cameras, in core order (custom R3), or the user cameras in theirs (custom-cameras R19)
  measured: RunMeasurements; // what the sheet canvases of the overlay's cards are worked out from (custom R5)
}

// Custom R3, R5: what the setup overlay shows before any edit: one snapshot per core camera, drawn like a run's sheets, and the measurements behind the cards' canvas boxes.
// With `albedo` (Metal-Roughness, mask-generation R23) the snapshots are drawn the way a mask run draws a sheet, whatever render and border the panel has.
// custom-cameras R27: auxiliary views are chosen only when `withAux` asks for them.
export async function captureSetupPreview(deps: SetupPreviewDeps, request: { atlasRender: AtlasRender; tileBorder: boolean; albedo?: ImageBitmap; coreViews?: UserCameraRecord[]; withAux?: boolean }, hooks: Hooks): Promise<{ ok: true; value: SetupPreview } | { ok: false; error: RunError }> {
  const { coreViews, withAux = false } = request; // custom-cameras R20: the plan's own cameras stand in for the core views
  const selection = deps.engine.chooseCameras(deps.renderer, deps.model, { ...DEFAULT_SELECTION_OPTIONS, ...buildAuxSelection(withAux), ...(coreViews ? { coreViews } : {}) }, hooks);
  if (!selection.ok) return { ok: false, error: runErrorFromEngine(selection.error) };
  const cores = selection.value.cameras.slice(0, coreViews?.length ?? CORE_CAMERA_COUNT);
  const trims = deps.engine.measureTrimRects(deps.renderer, deps.model.geometry, cores, hooks);
  if (!trims.ok) return { ok: false, error: runErrorFromEngine(trims.error) };
  // Snapshot-orientation R6: the overlay's thumbnails carry no view marks.
  const options = request.albedo === undefined ? { ...buildSnapshotOptions(request.atlasRender, request.tileBorder, deps.snapshotLook), viewMarks: false } : maskSnapshotOptions(request.albedo);
  const taken = await deps.engine.captureSnapshots(deps.renderer, deps.model, cores, SNAPSHOT_SIDE_PX, hooks, options);
  if (!taken.ok) return { ok: false, error: runErrorFromEngine(taken.error) };
  return { ok: true, value: { snapshots: taken.value.map((snapshot) => snapshot.png), measured: { selection: selection.value, trims: trims.value.map(addTileMargin) } } };
}

// Custom R5: what each sheet of the plan will look like, the aux sheet last: its canvas aspect and where each tile goes, taken from the engine's fit
// (the same one the run uses). Null for a sheet that has no camera or whose model offers no size that holds its views.
export function describeSheetPreviews(plan: CustomPlanRecord, measured: RunMeasurements, deps: PlanSheetJobsDeps): (SheetPreview | null)[] {
  const previewOf = (alone: CustomPlanRecord): SheetPreview | null => {
    const jobs = planSheetJobs(alone, measured, deps);
    if (!jobs.ok) return null;
    const job = jobs.value[0]!;
    return { aspect: job.expectedAspect, tiles: job.fit.tiles.map((tile, index) => ({ camera: job.cameras[index] ?? null, x: tile.cropRect.x, y: tile.cropRect.y, w: tile.cropRect.w, h: tile.cropRect.h })) };
  };
  const sheets = plan.sheets.map((sheet) => (sheet.cameras.length === 0 ? null : previewOf({ sheets: [sheet], aux: null })));
  return plan.aux === null ? sheets : [...sheets, previewOf({ sheets: [], aux: plan.aux })];
}

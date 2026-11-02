import type { Canvas, CustomPlanRecord, Result, RunError, SheetSettings } from '../../generation';
import type { fitAuxGrid, fitSheet, FractionRect } from '../../projection/engine';
import type { RunMeasurements, SheetJob } from './customTypes';

export interface PlanSheetJobsDeps {
  engine: { fitSheet: typeof fitSheet; fitAuxGrid: typeof fitAuxGrid };
  listCanvases: (settings: SheetSettings, idealAspect?: number) => Canvas[];
  maxRenderPx?: number; // the graphics card's maximum texture size: no snapshot is drawn larger (R12)
}

// Custom R12: a sheet with more than 3 perspectives (each aux view counts) is drawn with its long side at 2048 px, any other at 1024; never 4096.
export const planSnapshotSide = (perspectiveCount: number): 1024 | 2048 => (perspectiveCount > 3 ? 2048 : 1024);

// R12: the asked side, also capped at what the graphics card can draw (a weak card renders smaller instead of refusing the run).
const capSnapshotSide = (side: number, maxRenderPx: number | undefined): number => (maxRenderPx === undefined || !(maxRenderPx > 0) ? side : Math.min(side, maxRenderPx)); // 0: the card's limit is not known yet

const refuse = (message: string): { ok: false; error: RunError } => ({ ok: false, error: { category: 'engine', retryable: false, message } });

// The canvases worth trying for tiles of these shapes: for a model that takes any size under a budget, the best near an all-in-a-row
// and near an all-in-a-column sheet, plus whatever a list model offers.
function listCandidateCanvases(settings: SheetSettings, trims: FractionRect[], listCanvases: PlanSheetJobsDeps['listCanvases']): Canvas[] {
  const widthSum = trims.reduce((sum, trim) => sum + trim.w, 0);
  const heightSum = trims.reduce((sum, trim) => sum + trim.h, 0);
  const rowAspect = widthSum / Math.max(...trims.map((trim) => trim.h));
  const columnAspect = Math.max(...trims.map((trim) => trim.w)) / heightSum;
  const seen = new Set<string>();
  return [...listCanvases(settings, rowAspect), ...listCanvases(settings, columnAspect)].filter((canvas) => {
    const key = `${canvas.width}x${canvas.height}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// R10: the canvases worth trying for `count` square tiles: for each grid (c columns, ceil(count / c) rows) the model's canvases near that grid's
// aspect, so a budget model offers a wide or tall canvas when it gives larger tiles; a list model gives the same list each time (deduped).
function listAuxCandidateCanvases(settings: SheetSettings, count: number, listCanvases: PlanSheetJobsDeps['listCanvases']): Canvas[] {
  const seen = new Set<string>();
  const found: Canvas[] = [];
  for (let columns = 1; columns <= count; columns += 1) {
    for (const canvas of listCanvases(settings, columns / Math.ceil(count / columns))) {
      const key = `${canvas.width}x${canvas.height}`;
      if (seen.has(key)) continue;
      seen.add(key);
      found.push(canvas);
    }
  }
  return found;
}

// Custom R9-R12: one job per sheet of the plan, core sheets in plan order and the aux sheet last, each with its canvas, tile placement and the
// aspect its returned image must have. Pure: the measurements and the canvas lists are given.
export function planSheetJobs(plan: CustomPlanRecord, measured: RunMeasurements, deps: PlanSheetJobsDeps): Result<SheetJob[], RunError> {
  const jobs: SheetJob[] = [];
  for (const [position, sheet] of plan.sheets.entries()) {
    const trims = sheet.cameras.map((camera) => measured.trims[camera]!);
    const canvases = listCandidateCanvases(sheet.settings, trims, deps.listCanvases);
    const fit = deps.engine.fitSheet(trims, canvases, capSnapshotSide(planSnapshotSide(sheet.cameras.length), deps.maxRenderPx));
    if (fit === null) return refuse(`Image ${position + 1}: the model offers no image size that holds these views.`);
    jobs.push({ index: position, kind: 'core', settings: sheet.settings, cameras: sheet.cameras, fit, trims, expectedAspect: fit.canvas.width / fit.canvas.height });
  }
  if (plan.aux === null) return { ok: true, value: jobs };

  const auxCount = measured.selection.selection.auxCameraIds.length;
  if (auxCount === 0) return refuse('No auxiliary views could be chosen for this model.');
  const fit = deps.engine.fitAuxGrid(auxCount, listAuxCandidateCanvases(plan.aux.settings, auxCount, deps.listCanvases), capSnapshotSide(planSnapshotSide(auxCount), deps.maxRenderPx));
  if (fit === null) return refuse(`Image ${plan.sheets.length + 1}: the model offers no image size that holds the auxiliary views.`);
  jobs.push({ index: plan.sheets.length, kind: 'aux', settings: plan.aux.settings, cameras: [], fit, trims: [], expectedAspect: fit.canvas.width / fit.canvas.height });
  return { ok: true, value: jobs };
}

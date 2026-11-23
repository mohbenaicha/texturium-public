import type { AtlasRender, CustomPlanRecord } from '../../generation';
import type { SnapshotLook } from '../../projection/engine';
import { buildSnapshotOptions } from '../captureViews';
import { captureJob, gatherMeasurements } from './captureCustomSheets';
import type { CustomGenerateDeps } from './customTypes';
import { planSheetJobs, type PlanSheetJobsDeps } from './planSheetJobs';

export interface PreviewAuxSheetDeps extends Pick<PlanSheetJobsDeps, 'listCanvases' | 'maxRenderPx'>, Pick<CustomGenerateDeps, 'renderer' | 'model'> {
  engine: Pick<CustomGenerateDeps['engine'], 'chooseCameras' | 'measureTrimRects' | 'fitSheet' | 'fitAuxGrid' | 'captureSheet'>;
  snapshotLook: () => SnapshotLook;
}

type Hooks = { signal: AbortSignal; onProgress: (update: { fraction: number }) => void };

/**
 * Custom R51: the aux sheet as a run would send it, for the plan as it stands: the aux views chosen with only the assigned cores counted as covered (engine R56),
 * drawn in the aux sheet's tiles with the panel's atlas render and tile border. Nothing goes to a provider and nothing is stored.
 */
export async function previewAuxSheet(request: { plan: CustomPlanRecord; atlasRender: AtlasRender; tileBorder: boolean }, deps: PreviewAuxSheetDeps, hooks: Hooks): Promise<{ ok: true; value: Blob } | { ok: false; error: string }> {
  const { plan } = request;
  if (plan.aux === null) return { ok: false, error: 'Include the auxiliary cameras first.' };
  const measured = gatherMeasurements(plan, deps, hooks);
  if (!measured.ok) return { ok: false, error: measured.error.message };
  const jobs = planSheetJobs({ sheets: [], aux: plan.aux }, measured.value, deps);
  if (!jobs.ok) return { ok: false, error: jobs.error.message };
  const auxJob = { ...jobs.value[0]!, index: plan.sheets.length }; // its place in the set, after the core sheets
  const captured = await captureJob(auxJob, measured.value, buildSnapshotOptions(request.atlasRender, request.tileBorder, deps.snapshotLook), deps, hooks);
  return captured.ok ? { ok: true, value: captured.value.png } : { ok: false, error: captured.error.message };
}

import type { RunError } from '../../generation';
import type { ProjectionSession, SetImages } from '../../projection/engine';
import { SET_SCHEMA_VERSION, type SavedSetRecord } from '../../projects/records/savedSetRecord';
import { runErrorFromEngine, runErrorFromStore } from '../generateRunErrors';
import type { NewSetInput } from '../../projects/ProjectStore';
import { buildCustomSetRecord } from './buildCustomSetRecord';
import { asMaskSetRecord } from './buildMaskSetRecord';
import type { CustomGenerateDeps, RunMeasurements, SheetJob, SheetProgress } from './customTypes';

export type KeepCustomDeps = Pick<CustomGenerateDeps, 'renderer' | 'model' | 'decodeImage' | 'waitForPaint' | 'report' | 'signal' | 'newId' | 'now'> & {
  engine: Pick<CustomGenerateDeps['engine'], 'createSession' | 'createDefaultLayerValues'>;
  store: CustomGenerateDeps['store'];
};

export interface KeepCustomArgs {
  projectId: string;
  prompt: string;
  enhancedPrompt?: string; // absent on a mask run
  jobs: SheetJob[];
  progress: SheetProgress[]; // sheets without a validated image are left out (R29)
  measurements: RunMeasurements;
  mask?: { plan: NonNullable<NewSetInput['maskPlan']>; underlay: ImageBitmap }; // mask-generation R22: the set is a mask set; the session takes the underlay when it opens
}

export type KeepCustomResult = { ok: true; value: { set: SavedSetRecord; session: ProjectionSession } } | { ok: false; error: RunError };

const CANCELLED: RunError = { category: 'aborted', retryable: false, message: 'Cancelled.' };

// The images of the new set for the engine: decoded one at a time when it asks, from the validated files in memory.
function openFromBlobs(blobs: Blob[], sizes: SetImages['sizes'], decodeImage: KeepCustomDeps['decodeImage']): SetImages {
  return {
    sizes,
    async open(index) {
      try {
        return { ok: true, value: await decodeImage(blobs[index]!) };
      } catch (problem) {
        return { ok: false, error: { code: 'image-unreadable', message: `The set's image ${index + 1} could not be read.`, detail: problem instanceof Error ? problem.message : String(problem) } };
      }
    },
  };
}

// Custom R20, R29: the image files first, then the set record (the commit marker), then the session. Any failure after the first file
// was written removes the set again, so a failed or cancelled run leaves nothing; a crash in between leaves a record-less folder that
// the next writer-open sweeps (useOrphanSetFileSweep).
export async function keepCustomSet(args: KeepCustomArgs, deps: KeepCustomDeps): Promise<KeepCustomResult> {
  if (deps.signal.aborted) return { ok: false, error: CANCELLED };
  const setId = deps.newId();
  const custom = buildCustomSetRecord({ ...args, setId, createdAt: deps.now().toISOString(), layerValues: deps.engine.createDefaultLayerValues() });
  const record = args.mask === undefined ? custom : asMaskSetRecord(custom, args.mask.plan);
  const blobs = args.jobs.flatMap((job) => {
    const image = args.progress[job.index]?.image;
    return image === undefined || args.progress[job.index]?.captured === undefined ? [] : [image.blob];
  });
  const abandon = async (error: RunError): Promise<KeepCustomResult> => {
    await deps.store.deleteSet(setId); // best effort: removes the record and its files
    await deps.store.sweepOrphanSetFiles(args.projectId, setId); // no record yet (a write or the record failed): deleteSet found nothing, so the files go here
    return { ok: false, error };
  };

  for (const [position, blob] of blobs.entries()) {
    const written = await deps.store.writeBlob(args.projectId, record.images[position]!.blobKey, blob);
    if (!written.ok) return abandon(runErrorFromStore(written.error));
  }
  const recorded = await deps.store.saveSet(args.projectId, record);
  if (!recorded.ok) return abandon(runErrorFromStore(recorded.error));

  await deps.waitForPaint();
  const images = openFromBlobs(blobs, record.images.map((image) => ({ width: image.width, height: image.height })), deps.decodeImage);
  const hooks = { signal: deps.signal, onProgress: (update: { fraction: number }) => deps.report('validate', update.fraction) };
  const session = args.mask === undefined
    ? await deps.engine.createSession(deps.renderer, deps.model, record, images, [], hooks)
    : await deps.engine.createSession(deps.renderer, deps.model, { ...record, palette: args.mask.plan.palette }, images, [], hooks, { underlay: args.mask.underlay });
  if (!session.ok) return abandon(runErrorFromEngine(session.error));
  if (deps.signal.aborted) {
    session.value.dispose();
    return abandon(CANCELLED);
  }
  return { ok: true, value: { set: { ...record, schemaVersion: SET_SCHEMA_VERSION, projectId: args.projectId }, session: session.value } };
}

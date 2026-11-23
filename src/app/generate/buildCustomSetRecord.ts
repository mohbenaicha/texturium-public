import { CORE_CAMERA_COUNT } from '../../generation';
import type { CameraRecord, SelectionRecord, AtlasRecord } from '../../projection/engine';
import type { NewSetInput } from '../../projects/ProjectStore';
import { setImageBlobKey } from '../../projects/records/blobKeys';
import type { RunMeasurements, SheetJob, SheetProgress } from './customTypes';

const WHOLE_IMAGE = { x: 0, y: 0, w: 1, h: 1 };

export interface CustomSetParts {
  setId: string;
  createdAt: string;
  prompt: string;
  enhancedPrompt?: string; // absent on a mask run (mask-generation R22)
  jobs: SheetJob[];
  progress: SheetProgress[];
  measurements: RunMeasurements;
  layerValues: NewSetInput['layerValues'];
}

// Custom R20, R22, R23, R25, R29: the set record of the sheets that have a validated image, in sheet order (their place in the set is
// the new image index). A core camera whose sheet has no image is unassigned: its rig, its measured trim and a whole-image crop that is
// never read. Aux views of a missing aux sheet are not in the set.
export function buildCustomSetRecord({ setId, createdAt, prompt, enhancedPrompt, jobs, progress, measurements, layerValues }: CustomSetParts): NewSetInput {
  const kept = jobs.flatMap((job) => {
    const sheet = progress[job.index];
    return sheet?.image !== undefined && sheet.captured !== undefined ? [{ job, captured: sheet.captured, image: sheet.image }] : [];
  });
  const withNewIndex = (cameras: CameraRecord[], position: number): CameraRecord[] => cameras.map((camera) => ({ ...camera, imageIndex: position }));
  const placed = new Map<string, CameraRecord>();
  const aux: CameraRecord[] = [];
  kept.forEach(({ captured }, position) => {
    const cameras = withNewIndex(captured.cameras, position);
    if (captured.kind === 'aux') aux.push(...cameras);
    else cameras.forEach((camera) => placed.set(camera.id, camera));
  });
  const core = Array.from({ length: CORE_CAMERA_COUNT }, (_, index): CameraRecord => {
    const rig = measurements.selection.cameras[index]!;
    return placed.get(rig.id) ?? { ...rig, cropRect: WHOLE_IMAGE, trimRect: measurements.trims[index]!, imageIndex: null };
  });

  const atlases = kept.map(({ captured }): AtlasRecord => ({
    canvas: captured.renderCanvas,
    kind: captured.kind,
    cameraIds: captured.cameras.map((camera) => camera.id),
    squarePx: captured.squarePx,
    layout: 'trimmed',
    shrinkShare: 0,
    droppedAuxIds: [],
  }));
  const chosen = measurements.selection.selection;
  const selection: SelectionRecord = aux.length === 0 ? { ...chosen, auxCameraIds: [], requiredAuxCount: 0 } : chosen;
  const lead = kept[0]!.job.settings;
  return {
    id: setId,
    kind: 'albedo' as const,
    createdAt,
    prompt,
    ...(enhancedPrompt === undefined ? {} : { enhancedPrompt }),
    provider: lead.provider,
    modelId: lead.modelId,
    atlases,
    cameras: [...core, ...aux],
    selection,
    images: kept.map(({ image }, position) => ({ ...image.record, blobKey: setImageBlobKey(setId, position) })),
    sheetRequests: kept.map(({ job }) => ({ provider: job.settings.provider, modelId: job.settings.modelId, resolutionKey: job.settings.resolutionKey, quality: job.settings.quality })),
    layerValues,
    status: 'ready',
  };
}

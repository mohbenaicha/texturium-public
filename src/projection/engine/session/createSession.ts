import type { BufferGeometry, WebGLRenderer } from 'three';
import { AllocationLedger } from '../budget/allocationLedger';
import { engineFailure, type EngineError, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { ProjectionSession } from '../ProjectionSession';
import { computeMapSizePx } from '../reproject/reprojectParams';
import { LAYER_COUNT } from '../weights/layerValues';
import { findInvalidTileRecord } from './brushTileMirror';
import { buildSessionGpu, type SessionGpu } from './buildSessionResources';
import { claimSessionSlot } from './sessionSlot';
import type { BrushTileRecord, ProjectionSetRecord } from './sessionTypes';

// Everything createSession has built; the session takes ownership.
export interface SessionParts {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  set: ProjectionSetRecord;
  returned: ImageBitmap;
  gpu: SessionGpu;
  ledger: AllocationLedger;
  brushTiles: BrushTileRecord[];
  releaseSlot: () => void;
}

// Enters a projection set: claims the one session slot (R34), builds the GPU set from the returned image (decoded once by the
// caller) and the stored brush tiles, and measures the overlap table once. The session keeps `returned` until dispose().
export async function createSession(
  renderer: WebGLRenderer,
  model: LoadedModel,
  set: ProjectionSetRecord,
  returned: ImageBitmap,
  brushTiles: BrushTileRecord[],
  hooks: ProgressHooks = {},
): Promise<Result<ProjectionSession>> {
  const releaseSlot = claimSessionSlot();
  if (!releaseSlot) return engineFailure('session-active', 'Another projection session is still open; dispose it first.');
  const refuse = (error: EngineError): { ok: false; error: EngineError } => {
    releaseSlot();
    return { ok: false, error };
  };
  if (set.cameras.length < LAYER_COUNT) return refuse({ code: 'internal', message: 'A projection set needs the six core cameras.' });
  if (findInvalidTileRecord(brushTiles, computeMapSizePx(set.atlas.sizePx))) return refuse({ code: 'internal', message: 'A stored brush tile does not fit the brush maps.' });

  const ledger = new AllocationLedger();
  try {
    const gpu = await buildSessionGpu(renderer, { geometry: model.geometry, cameras: set.cameras, returned, atlas: set.atlas, brushTiles }, ledger, hooks);
    if (!gpu.ok) return refuse(gpu.error);
    return { ok: true, value: new ProjectionSession({ renderer, geometry: model.geometry, set, returned, gpu: gpu.value, ledger, brushTiles, releaseSlot }) };
  } catch (error) {
    return refuse({ code: 'internal', message: 'The projection session could not be created.', detail: error instanceof Error ? error.message : String(error) });
  }
}

import type { BufferGeometry, IUniform, WebGLRenderer } from 'three';
import { AllocationLedger } from '../budget/allocationLedger';
import { engineFailure, type EngineError, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import { atlasSidePx } from '../capture/captureTypes';
import type { LoadedModel } from '../model/modelTypes';
import { ProjectionSession } from '../ProjectionSession';
import { sourceFromBitmap, sourceFromSetImages, type ImageSource, type SetImages } from '../reproject/imageSource';
import { computeCutCos, resolveMaxAngleDeg } from '../reproject/maxAngle';
import { computeMapSizePx } from '../reproject/reprojectParams';
import { LAYER_COUNT } from '../weights/layerValues';
import { findInvalidTileRecord } from './brushTileMirror';
import { buildSessionGpu, type SessionGpu } from './buildSessionResources';
import { SET_KIND_POLICY } from './setPolicy';
import { claimSessionSlot } from './sessionSlot';
import type { BrushTileRecord, ProjectionSetRecord } from './sessionTypes';

// Everything createSession has built; the session takes ownership.
export interface SessionParts {
  renderer: WebGLRenderer;
  geometry: BufferGeometry;
  set: ProjectionSetRecord;
  images: ImageSource;
  gpu: SessionGpu;
  ledger: AllocationLedger;
  brushTiles: BrushTileRecord[];
  cutCos: IUniform<number>; // R55: the max-angle uniform the GPU set was built with; the session writes it when the angle changes
  underlay?: ImageBitmap; // a mask set's albedo picture, shown under the masks (mask-mode R9)
  releaseSlot: () => void;
}

export interface CreateSessionOptions {
  underlay?: ImageBitmap; // read for a set whose kind has an underlay; the session owns the bitmap once it is created (it closes it on dispose), and the caller closes it when no session results
}

// A set with one image can be given as that decoded bitmap (the standard set); several images are given as an opener.
const isSetImages = (images: SetImages | ImageBitmap): images is SetImages => 'open' in images;

// Enters a projection set: claims the one session slot (R34), builds the GPU set from the returned images (decoded one at a time
// by the opener, or the one bitmap the caller decoded) and the stored brush tiles, and measures the overlap table once. The
// session keeps the opener (or the bitmap) until dispose(), so a rebuild can read the images again.
export async function createSession(
  renderer: WebGLRenderer,
  model: LoadedModel,
  set: ProjectionSetRecord,
  images: SetImages | ImageBitmap,
  brushTiles: BrushTileRecord[],
  hooks: ProgressHooks = {},
  options: CreateSessionOptions = {},
): Promise<Result<ProjectionSession>> {
  const releaseSlot = claimSessionSlot();
  if (!releaseSlot) return engineFailure('session-active', 'Another projection session is still open; dispose it first.');
  const refuse = (error: EngineError): { ok: false; error: EngineError } => {
    releaseSlot();
    return { ok: false, error };
  };
  const source = isSetImages(images) ? sourceFromSetImages(images) : sourceFromBitmap(images);
  if (set.cameras.length < LAYER_COUNT) return refuse({ code: 'internal', message: 'A projection set needs the six core cameras.' });
  if (set.atlases.length === 0 || set.atlases.length !== source.sizes.length) return refuse({ code: 'internal', message: 'A projection set needs one atlas for each of its images.' });
  if (findInvalidTileRecord(brushTiles, computeMapSizePx(Math.max(...set.atlases.map(atlasSidePx))))) return refuse({ code: 'internal', message: 'A stored brush tile does not fit the brush maps.' });

  const ledger = new AllocationLedger();
  const cutCos = { value: computeCutCos(resolveMaxAngleDeg(set.maxAngleDeg)) }; // R55: made here so the first build and every rebuild share it
  try {
    const gpu = await buildSessionGpu(renderer, { geometry: model.geometry, cameras: set.cameras, images: source, atlases: set.atlases, brushTiles, cutCos, ...(SET_KIND_POLICY[set.kind ?? 'albedo'].upload === 'palette-snap' ? { palette: set.palette ?? [] } : {}) }, ledger, hooks);
    if (!gpu.ok) return refuse(gpu.error);
    return { ok: true, value: new ProjectionSession({ renderer, geometry: model.geometry, set, images: source, gpu: gpu.value, ledger, brushTiles, cutCos, ...(options.underlay ? { underlay: options.underlay } : {}), releaseSlot }) };
  } catch (error) {
    return refuse({ code: 'internal', message: 'The projection session could not be created.', detail: error instanceof Error ? error.message : String(error) });
  }
}

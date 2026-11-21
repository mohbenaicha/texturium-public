import type { WebGLRenderer } from 'three';
import { DEFAULT_SELECTION_OPTIONS, MASK_ATLAS_BACKGROUND, SHEET_LABELS } from '../../projection/engine';
import type { captureAtlas, CapturedAtlas, captureLabelledSheet, chooseCameras, EngineError, LoadedModel, SelectionResult } from '../../projection/engine';

const CORE_COUNT = 6;
// The capture is three engine calls (choose, atlas, sheet): the atlas is the long one.
const CHOOSE_SHARE = 0.1;
const ATLAS_SHARE = 0.8;

export interface CaptureMaskViewsDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: { chooseCameras: typeof chooseCameras; captureAtlas: typeof captureAtlas; captureLabelledSheet: typeof captureLabelledSheet };
  signal: AbortSignal;
}

export interface CaptureMaskViewsResult {
  atlas: CapturedAtlas; // the unlit albedo atlas that is sent to the image model
  selection: SelectionResult; // the six core cameras only
  sheetPng: Blob; // the labelled sheet the describe model sees; never sent to the image model and not saved
}

export type CaptureMaskViewsOutcome = { ok: true; value: CaptureMaskViewsResult } | { ok: false; error: EngineError };

/**
 * mask-generation R4, R6: the two pictures of a mask run, from one camera set: the standard six-core atlas drawn unlit from the albedo on a mid-grey background
 * with no tile border, and the labelled 3 x 2 sheet of the same six views. No auxiliary or fill views are chosen.
 */
export async function captureMaskViews(request: { atlasSizePx: number; sheetMaxPx: number }, albedo: ImageBitmap, deps: CaptureMaskViewsDeps, onProgress: (fraction: number) => void = () => undefined): Promise<CaptureMaskViewsOutcome> {
  const chosen = deps.engine.chooseCameras(deps.renderer, deps.model, { ...DEFAULT_SELECTION_OPTIONS, stopRule: 'count', count: 0, maxAux: 0 }, {
    signal: deps.signal,
    onProgress: (update) => onProgress(update.fraction * CHOOSE_SHARE),
  });
  if (!chosen.ok) return chosen;
  const selection: SelectionResult = { ...chosen.value, cameras: chosen.value.cameras.slice(0, CORE_COUNT), selection: { ...chosen.value.selection, auxCameraIds: [], requiredAuxCount: 0 } };
  const atlas = await deps.engine.captureAtlas(
    deps.renderer,
    deps.model,
    selection,
    request.atlasSizePx,
    { signal: deps.signal, onProgress: (update) => onProgress(CHOOSE_SHARE + update.fraction * ATLAS_SHARE) },
    { albedo, background: MASK_ATLAS_BACKGROUND },
  );
  if (!atlas.ok) return atlas;
  const sheet = await deps.engine.captureLabelledSheet(deps.renderer, deps.model, albedo, selection.cameras, SHEET_LABELS, { maxSidePx: request.sheetMaxPx }, { signal: deps.signal });
  if (!sheet.ok) return sheet;
  onProgress(1);
  return { ok: true, value: { atlas: atlas.value, selection, sheetPng: sheet.value } };
}

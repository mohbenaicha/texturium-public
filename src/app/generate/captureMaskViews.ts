import type { WebGLRenderer } from 'three';
import { DEFAULT_SELECTION_OPTIONS, MASK_ATLAS_BACKGROUND, SHEET_LABELS } from '../../projection/engine';
import type { captureAtlas, CapturedAtlas, captureLabelledSheet, chooseCameras, EngineError, LoadedModel, SelectionResult, SnapshotOptions } from '../../projection/engine';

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

export type CaptureMaskAtlasDeps = Pick<CaptureMaskViewsDeps, 'renderer' | 'model' | 'signal'> & { engine: Pick<CaptureMaskViewsDeps['engine'], 'chooseCameras' | 'captureAtlas'> };

const ATLAS_PART = CHOOSE_SHARE + ATLAS_SHARE; // of captureMaskViews's bar; the labelled sheet is the rest

/** mask-generation R4, R19, R23: the one look of every mask picture (the atlas, a custom sheet and the setup snapshots): the albedo unlit on mid grey with no tile border. */
export const maskSnapshotOptions = (albedo: ImageBitmap): SnapshotOptions => ({ style: { kind: 'albedo', image: albedo }, background: MASK_ATLAS_BACKGROUND, tileBorder: false });

/**
 * mask-generation R4, R23: the six core cameras only (no auxiliary or fill views) and the atlas drawn from them in the look above. A run takes it with the
 * labelled sheet (`captureMaskViews`); the Preview atlas eye takes it alone.
 */
export async function captureMaskAtlas(request: { atlasSizePx: number }, albedo: ImageBitmap, deps: CaptureMaskAtlasDeps, onProgress: (fraction: number) => void = () => undefined): Promise<{ ok: true; value: { atlas: CapturedAtlas; selection: SelectionResult } } | { ok: false; error: EngineError }> {
  const chosen = deps.engine.chooseCameras(deps.renderer, deps.model, { ...DEFAULT_SELECTION_OPTIONS, stopRule: 'count', count: 0, maxAux: 0 }, {
    signal: deps.signal,
    onProgress: (update) => onProgress((update.fraction * CHOOSE_SHARE) / ATLAS_PART),
  });
  if (!chosen.ok) return chosen;
  const selection: SelectionResult = { ...chosen.value, cameras: chosen.value.cameras.slice(0, CORE_COUNT), selection: { ...chosen.value.selection, auxCameraIds: [], requiredAuxCount: 0 } };
  const atlas = await deps.engine.captureAtlas(
    deps.renderer,
    deps.model,
    selection,
    request.atlasSizePx,
    { signal: deps.signal, onProgress: (update) => onProgress((CHOOSE_SHARE + update.fraction * ATLAS_SHARE) / ATLAS_PART) },
    maskSnapshotOptions(albedo),
  );
  if (!atlas.ok) return atlas;
  return { ok: true, value: { atlas: atlas.value, selection } };
}

/**
 * mask-generation R4, R6: the two pictures of a mask run, from one camera set: the standard six-core atlas drawn unlit from the albedo on a mid-grey background
 * with no tile border, and the labelled 3 x 2 sheet of the same six views. No auxiliary or fill views are chosen.
 */
export async function captureMaskViews(request: { atlasSizePx: number; sheetMaxPx: number }, albedo: ImageBitmap, deps: CaptureMaskViewsDeps, onProgress: (fraction: number) => void = () => undefined): Promise<CaptureMaskViewsOutcome> {
  const taken = await captureMaskAtlas(request, albedo, deps, (fraction) => onProgress(fraction * ATLAS_PART));
  if (!taken.ok) return taken;
  const { atlas, selection } = taken.value;
  const sheet = await deps.engine.captureLabelledSheet(deps.renderer, deps.model, albedo, selection.cameras, SHEET_LABELS, { maxSidePx: request.sheetMaxPx }, { signal: deps.signal });
  if (!sheet.ok) return sheet;
  onProgress(1);
  return { ok: true, value: { atlas, selection, sheetPng: sheet.value } };
}

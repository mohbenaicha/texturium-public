import type { WebGLRenderer } from 'three';
import type { AtlasRender } from '../generation';
import { DEFAULT_SELECTION_OPTIONS } from '../projection/engine';
import type { captureAtlas, CapturedAtlas, chooseCameras, EngineError, LoadedModel, SelectionResult, SnapshotLook, SnapshotOptions } from '../projection/engine';

// The capture is two engine calls (choose, then render): each fills half of its bar.
const CHOOSE_SHARE = 0.5;

export interface CaptureViewsDeps {
  renderer: WebGLRenderer;
  model: LoadedModel;
  engine: { chooseCameras: typeof chooseCameras; captureAtlas: typeof captureAtlas };
  snapshotLook: () => SnapshotLook; // the viewport's scene as shown (generate R37)
  signal: AbortSignal;
}

export type CaptureViewsResult = { ok: true; value: { atlas: CapturedAtlas; selection: SelectionResult } } | { ok: false; error: EngineError };

// Generate R7, R37: picks the cameras and captures the atlas, for a run and for the preview alike, so what the preview shows is what a run would send.
// With the viewport render the snapshots are a drawing of the viewport's scene, with the wireframe render the grey ones carry the triangle edges, and the grey render has no option; with `tileBorder` the engine also draws the white border around every tile (R40).
export async function captureViews(request: { atlasSizePx: number; atlasRender: AtlasRender; tileBorder: boolean }, deps: CaptureViewsDeps, onProgress: (fraction: number) => void = () => undefined): Promise<CaptureViewsResult> {
  const chosen = deps.engine.chooseCameras(deps.renderer, deps.model, DEFAULT_SELECTION_OPTIONS, {
    signal: deps.signal,
    onProgress: (update) => onProgress(update.fraction * CHOOSE_SHARE),
  });
  if (!chosen.ok) return chosen;
  const render: SnapshotOptions = request.atlasRender === 'viewport' ? { look: deps.snapshotLook() } : request.atlasRender === 'wireframe' ? { wireframe: true } : {};
  const options: SnapshotOptions = request.tileBorder ? { ...render, tileBorder: true } : render;
  const atlas = await deps.engine.captureAtlas(
    deps.renderer,
    deps.model,
    chosen.value,
    request.atlasSizePx,
    { signal: deps.signal, onProgress: (update) => onProgress(CHOOSE_SHARE + update.fraction * (1 - CHOOSE_SHARE)) },
    options,
  );
  if (!atlas.ok) return atlas;
  return { ok: true, value: { atlas: atlas.value, selection: chosen.value } };
}

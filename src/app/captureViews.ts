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

const snapshotOptionsFor = (render: AtlasRender, snapshotLook: () => SnapshotLook): SnapshotOptions => {
  if (render === 'viewport') return { look: snapshotLook() };
  if (render === 'wireframe') return { wireframe: true };
  if (render === 'depth') return { depth: true };
  if (render === 'depth-wireframe') return { depth: true, wireframe: true };
  return {};
};

// Generate R37, R40: how the snapshots of a run are drawn, for the standard atlas and the custom sheets alike.
// Snapshot-orientation R6: every colour run's snapshots carry the view marks (mask runs use their own options).
export function buildSnapshotOptions(render: AtlasRender, tileBorder: boolean, snapshotLook: () => SnapshotLook): SnapshotOptions {
  const options: SnapshotOptions = { ...snapshotOptionsFor(render, snapshotLook), viewMarks: true };
  return tileBorder ? { ...options, tileBorder: true } : options;
}

// Generate R7, R37: picks the cameras and captures the atlas, for a run and for the preview alike, so what the preview shows is what a run would send.
// With the viewport render the snapshots are a drawing of the viewport's scene, the wireframe and depth renders map to the engine's `wireframe` and `depth` options, and the grey render has no render option; with `tileBorder` the engine also draws the white border around every tile (R40).
export async function captureViews(request: { atlasSizePx: number; atlasRender: AtlasRender; tileBorder: boolean }, deps: CaptureViewsDeps, onProgress: (fraction: number) => void = () => undefined): Promise<CaptureViewsResult> {
  const chosen = deps.engine.chooseCameras(deps.renderer, deps.model, DEFAULT_SELECTION_OPTIONS, {
    signal: deps.signal,
    onProgress: (update) => onProgress(update.fraction * CHOOSE_SHARE),
  });
  if (!chosen.ok) return chosen;
  const options = buildSnapshotOptions(request.atlasRender, request.tileBorder, deps.snapshotLook);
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

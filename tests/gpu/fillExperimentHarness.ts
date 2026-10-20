import { WebGLRenderer } from 'three';
import { chooseCameras, DEFAULT_SELECTION_OPTIONS, ensureUvs, loadModel } from '../../src/projection/engine/index';
import { measureTrimRects } from '../../src/projection/engine/capture/measureTrimRects';
import { renderGreySnapshots } from '../../src/projection/engine/capture/renderGreySnapshots';
import { layoutAtlas } from '../../src/projection/engine/capture/layout/layoutAtlas';
import { DEFAULT_LAYOUT_POLICY } from '../../src/projection/engine/capture/layout/layoutPolicy';
import type { TilePlacement } from '../../src/projection/engine/capture/layout/layoutTypes';
import type { Result } from '../../src/projection/engine/errors';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';

// R50 on the GPU: the engine's chooseCameras and layoutAtlas lay out the required aux views and fill the empty space with the
// further picks (each at the largest side that still packs). Then every tile is cut back out of the composite and compared with a
// render of that camera alone at the same place. (Started as the proof of concept; now it drives the engine code.)
const CORE_COUNT = 6;
const POLICY = DEFAULT_LAYOUT_POLICY;

export interface FillExperimentReport {
  ok: boolean;
  errorMessage?: string;
  requiredAux?: number;
  fillCandidates?: number;
  fillPlaced?: number;
  fillSides?: number[];
  layoutMs?: number;
  auxSharedSide?: number;
  tileAreaBeforePct?: number;
  tileAreaAfterPct?: number;
  tilesChecked?: number;
  tilesMismatching?: number;
  mismatchingPixels?: number;
  cropRectRoundTripExact?: boolean;
  overlapsOrOutside?: number;
  pngBase64?: string;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

const areaPct = (tiles: readonly TilePlacement[], atlasPx: number) =>
  Math.round((10000 * tiles.reduce((sum, tile) => sum + tile.content.w * tile.content.h, 0)) / (atlasPx * atlasPx)) / 100;

export interface FillLayout {
  cameras: RigCameraRecord[]; // every picked camera: 6 core, then the required aux, then the extra aux in pick order
  placements: TilePlacement[]; // core tiles in layer order, then the required and the placed extra aux (a skipped extra has none)
  baseTiles: TilePlacement[]; // the layout of the required views alone
  requiredAux: number;
  fillSides: number[];
  auxSharedSide: number;
  layoutMs: number; // time of the layoutAtlas call with the fill pass (recorded, not asserted)
}

// The engine path (T15): chooseCameras returns the required views and the fill views, layoutAtlas lays out the required ones and
// then fills the empty space; `baseTiles` is the layout of the required views alone, for the before/after tile area.
export function buildFillLayout(renderer: WebGLRenderer, model: LoadedModel, atlasPx: number, requiredGainPct: number): Result<FillLayout> {
  const chosen = chooseCameras(renderer, model, { ...DEFAULT_SELECTION_OPTIONS, minGainPct: requiredGainPct });
  if (!chosen.ok) return chosen;
  const cameras = chosen.value.cameras;
  const requiredAux = chosen.value.selection.requiredAuxCount;

  const silhouettes = measureTrimRects(renderer, model.geometry, cameras, {});
  if (!silhouettes.ok) return silhouettes;
  const sil = silhouettes.value;
  const coreSilhouettes = sil.slice(0, CORE_COUNT);
  const base = layoutAtlas({ atlasPx, coreSilhouettes, auxSilhouettes: sil.slice(CORE_COUNT, CORE_COUNT + requiredAux) }, POLICY);
  if (!base.ok) return base;
  if (base.value.layout !== 'trimmed') return { ok: false, error: { code: 'internal', message: 'the base layout fell back to the square layout' } };
  const startedAt = performance.now();
  const filled = layoutAtlas({ atlasPx, coreSilhouettes, auxSilhouettes: sil.slice(CORE_COUNT), requiredAuxCount: requiredAux }, POLICY);
  const layoutMs = performance.now() - startedAt;
  if (!filled.ok) return filled;

  const fillSides = filled.value.tiles.filter((tile) => tile.cameraIndex >= CORE_COUNT + requiredAux).map((tile) => tile.squarePx);
  return { ok: true, value: { cameras, placements: filled.value.tiles, baseTiles: base.value.tiles, requiredAux, fillSides, auxSharedSide: base.value.auxSidePx, layoutMs } };
}

export async function runFillExperiment(fileName: string, atlasPx: number, requiredGainPct: number): Promise<FillExperimentReport> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorMessage: loaded.error.message };
  const withUvs = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  if (!withUvs.ok) return { ok: false, errorMessage: withUvs.error.message };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const built = buildFillLayout(renderer, withUvs.value, atlasPx, requiredGainPct);
    if (!built.ok) return { ok: false, errorMessage: built.error.message };
    const { cameras, placements, baseTiles, requiredAux, fillSides, layoutMs } = built.value;
    const gapPx = POLICY.gapPx(atlasPx);
    const base = { value: { tiles: baseTiles, auxSidePx: built.value.auxSharedSide } };

    const composite = renderGreySnapshots(renderer, withUvs.value.geometry, cameras, placements, atlasPx, {});
    if (!composite.ok) return { ok: false, errorMessage: composite.error.message };

    let tilesMismatching = 0;
    let mismatchingPixels = 0;
    let cropRectRoundTripExact = true;
    let overlapsOrOutside = 0;
    for (const [index, tile] of placements.entries()) {
      const alone = renderGreySnapshots(renderer, withUvs.value.geometry, cameras, [tile], atlasPx, {});
      if (!alone.ok) return { ok: false, errorMessage: alone.error.message };
      let wrong = 0;
      for (let y = tile.content.y; y < tile.content.y + tile.content.h; y += 1) {
        for (let x = tile.content.x; x < tile.content.x + tile.content.w; x += 1) {
          const at = 4 * (y * atlasPx + x);
          if (composite.value[at] !== alone.value[at] || composite.value[at + 1] !== alone.value[at + 1] || composite.value[at + 2] !== alone.value[at + 2]) wrong += 1;
        }
      }
      if (wrong > 0) tilesMismatching += 1;
      mismatchingPixels += wrong;
      const back = { x: tile.cropRect.x * atlasPx, y: tile.cropRect.y * atlasPx, w: tile.cropRect.w * atlasPx, h: tile.cropRect.h * atlasPx };
      if (![back.x, back.y, back.w, back.h].every((value, k) => Math.abs(value - [tile.content.x, tile.content.y, tile.content.w, tile.content.h][k]!) < 1e-6)) cropRectRoundTripExact = false;
      const a = tile.content;
      if (a.x < gapPx || a.y < gapPx || a.x + a.w > atlasPx - gapPx || a.y + a.h > atlasPx - gapPx) overlapsOrOutside += 1;
      for (const other of placements.slice(index + 1)) {
        const b = other.content;
        if (a.x < b.x + b.w + 2 * gapPx && b.x < a.x + a.w + 2 * gapPx && a.y < b.y + b.h + 2 * gapPx && b.y < a.y + a.h + 2 * gapPx) overlapsOrOutside += 1;
      }
    }

    const canvas = new OffscreenCanvas(atlasPx, atlasPx);
    canvas.getContext('2d')!.putImageData(new ImageData(composite.value as Uint8ClampedArray<ArrayBuffer>, atlasPx, atlasPx), 0, 0);
    return {
      ok: true,
      requiredAux,
      fillCandidates: cameras.length - CORE_COUNT - requiredAux,
      fillPlaced: fillSides.length,
      fillSides,
      layoutMs: Math.round(layoutMs),
      auxSharedSide: base.value.auxSidePx,
      tileAreaBeforePct: areaPct(base.value.tiles, atlasPx),
      tileAreaAfterPct: areaPct(placements, atlasPx),
      tilesChecked: placements.length,
      tilesMismatching,
      mismatchingPixels,
      cropRectRoundTripExact,
      overlapsOrOutside,
      pngBase64: await blobToBase64(await canvas.convertToBlob({ type: 'image/png' })),
    };
  } finally {
    renderer.dispose();
  }
}

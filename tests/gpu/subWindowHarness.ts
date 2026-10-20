import { WebGLRenderer } from 'three';
import { captureAtlas } from '../../src/projection/engine/capture/captureAtlas';
import { computeTileRect } from '../../src/projection/engine/capture/layout/computeScaleUp';
import type { TilePlacement } from '../../src/projection/engine/capture/layout/layoutTypes';
import { renderGreySnapshots } from '../../src/projection/engine/capture/renderGreySnapshots';
import { ensureUvs, loadModel } from '../../src/projection/engine/index';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';

const ATLAS_PX = 2048;
const BACKGROUND_RED = 0x30;
const TOLERATED_DIFFERENCE = 16;
const FULL = { x: 0, y: 0, w: 1, h: 1 };

export interface SubWindowTile {
  squarePx: number;
  tileWidth: number;
  tileHeight: number;
  cropWidthPx: number;
  cropHeightPx: number;
  mismatchPct: number; // share of tile pixels that differ from the full-square render by more than a few levels
  modelPixelsOutsideTile: number; // model pixels of the full-square render that lie outside the trimmed tile
}

export interface SubWindowSummary {
  ok: boolean;
  errorCode?: string;
  layout?: 'trimmed' | 'square';
  tiles?: SubWindowTile[];
}

// R49: each core tile of the captured atlas against the same camera rendered as a whole N x N square: the tile must equal the
// crop of the square at the trim rectangle, and the square must hold no model pixel outside the tile.
export async function subWindowFixture(fileName: string): Promise<SubWindowSummary> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorCode: loaded.error.code };
  const unwrapped = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  if (!unwrapped.ok) return { ok: false, errorCode: unwrapped.error.code };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const chosen = chooseCameras(renderer, unwrapped.value, { stopRule: 'count', count: 0, maxAux: 30, extraCandidates: false });
    if (!chosen.ok) return { ok: false, errorCode: chosen.error.code };
    const captured = await captureAtlas(renderer, unwrapped.value, chosen.value, ATLAS_PX);
    if (!captured.ok) return { ok: false, errorCode: captured.error.code };

    const bitmap = await createImageBitmap(captured.value.png);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    const atlasPixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;

    const tiles: SubWindowTile[] = [];
    for (let layer = 0; layer < 6; layer += 1) {
      const camera = captured.value.cameras[layer]!;
      const squarePx = captured.value.atlas.squarePx[layer]!;
      const tile = computeTileRect(camera.trimRect, squarePx);
      const whole: TilePlacement = { cameraIndex: layer, content: { x: 0, y: 0, w: squarePx, h: squarePx }, cropRect: FULL, trimRect: FULL, window: FULL, squarePx };
      const full = renderGreySnapshots(renderer, unwrapped.value.geometry, captured.value.cameras, [whole], squarePx);
      if (!full.ok) return { ok: false, errorCode: full.error.code };

      const cropX = Math.round(camera.cropRect.x * ATLAS_PX);
      const cropY = Math.round(camera.cropRect.y * ATLAS_PX);
      let mismatched = 0;
      for (let row = 0; row < tile.h; row += 1) {
        for (let column = 0; column < tile.w; column += 1) {
          const inAtlas = ((cropY + row) * ATLAS_PX + cropX + column) * 4;
          const inSquare = ((tile.y + row) * squarePx + tile.x + column) * 4;
          if (Math.abs(atlasPixels[inAtlas]! - full.value[inSquare]!) > TOLERATED_DIFFERENCE) mismatched += 1;
        }
      }
      let outside = 0;
      for (let row = 0; row < squarePx; row += 1) {
        for (let column = 0; column < squarePx; column += 1) {
          const inside = row >= tile.y && row < tile.y + tile.h && column >= tile.x && column < tile.x + tile.w;
          if (!inside && full.value[(row * squarePx + column) * 4] !== BACKGROUND_RED) outside += 1;
        }
      }
      tiles.push({
        squarePx,
        tileWidth: tile.w,
        tileHeight: tile.h,
        cropWidthPx: Math.round(camera.cropRect.w * ATLAS_PX),
        cropHeightPx: Math.round(camera.cropRect.h * ATLAS_PX),
        mismatchPct: Math.round((mismatched / (tile.w * tile.h)) * 10000) / 100,
        modelPixelsOutsideTile: outside,
      });
    }
    return { ok: true, layout: captured.value.atlas.layout, tiles };
  } finally {
    renderer.dispose();
  }
}

import type { WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import type { SelectionResult } from '../rig/rigTypes';
import type { CameraRecord, CapturedAtlas, SnapshotOptions } from './captureTypes';
import { drawTileBorders } from './drawTileBorders';
import { layoutAtlas } from './layout/layoutAtlas';
import { DEFAULT_LAYOUT_POLICY } from './layout/layoutPolicy';
import { measureTrimRects } from './measureTrimRects';
import { renderGreySnapshots } from './renderGreySnapshots';

const MIN_ATLAS_PX = 1024;
const MAX_ATLAS_PX = 4096;
const CORE_COUNT = 6;

async function encodePng(pixels: Uint8ClampedArray, atlasPx: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(atlasPx, atlasPx);
  canvas.getContext('2d')!.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, atlasPx, atlasPx), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

// R4, R9, R10, R45, R49: renders the grey snapshots of the chosen cameras (with `options.wireframe` also their triangle edges; with `options.look` that scene drawn instead), each trimmed to
// its silhouette and scaled up, into one square atlas PNG.
export async function captureAtlas(
  renderer: WebGLRenderer,
  model: LoadedModel,
  selection: SelectionResult,
  atlasSizePx: number,
  hooks: ProgressHooks = {},
  options: SnapshotOptions = {},
): Promise<Result<CapturedAtlas>> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;
  const limit = Math.min(MAX_ATLAS_PX, renderer.capabilities.maxTextureSize);
  if (!Number.isInteger(atlasSizePx) || atlasSizePx < MIN_ATLAS_PX || atlasSizePx > limit) {
    return {
      ok: false,
      error: { code: 'atlas-size-unsupported', message: `The atlas size must be a whole number from ${MIN_ATLAS_PX} to ${limit} pixels.` },
    };
  }

  const silhouettes = measureTrimRects(renderer, model.geometry, selection.cameras, hooks);
  if (!silhouettes.ok) return silhouettes;
  const layout = layoutAtlas(
    { atlasPx: atlasSizePx, coreSilhouettes: silhouettes.value.slice(0, CORE_COUNT), auxSilhouettes: silhouettes.value.slice(CORE_COUNT), requiredAuxCount: selection.selection.requiredAuxCount },
    DEFAULT_LAYOUT_POLICY,
  );
  if (!layout.ok) return layout;
  const { tiles, layout: kind, shrinkShare, droppedAuxIndices } = layout.value;
  const pixels = renderGreySnapshots(renderer, model.geometry, selection.cameras, tiles, atlasSizePx, hooks, options);
  if (!pixels.ok) return pixels;
  if (options.tileBorder === true) {
    drawTileBorders(pixels.value, atlasSizePx, tiles.map((placement) => placement.content));
  }
  let png: Blob;
  try {
    png = await encodePng(pixels.value, atlasSizePx);
  } catch (error) {
    return {
      ok: false,
      error: { code: 'internal', message: 'The atlas image could not be encoded.', detail: error instanceof Error ? error.message : String(error) },
    };
  }

  const cameras: CameraRecord[] = tiles.map((placement) => ({
    ...selection.cameras[placement.cameraIndex]!,
    cropRect: placement.cropRect,
    trimRect: placement.trimRect,
  }));
  return {
    ok: true,
    value: {
      png,
      cameras,
      atlas: {
        sizePx: atlasSizePx,
        cameraIds: cameras.map((camera) => camera.id),
        squarePx: tiles.map((placement) => placement.squarePx),
        layout: kind,
        shrinkShare,
        droppedAuxIds: droppedAuxIndices.map((index) => selection.cameras[CORE_COUNT + index]!.id),
      },
    },
  };
}

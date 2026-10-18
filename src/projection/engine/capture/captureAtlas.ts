import type { WebGLRenderer } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import type { SelectionResult } from '../rig/rigTypes';
import type { CameraRecord, CapturedAtlas } from './captureTypes';
import { layoutAtlas } from './layoutAtlas';
import { renderGreySnapshots } from './renderGreySnapshots';

const MIN_ATLAS_PX = 1024;
const MAX_ATLAS_PX = 4096;

async function encodePng(pixels: Uint8ClampedArray, atlasPx: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(atlasPx, atlasPx);
  canvas.getContext('2d')!.putImageData(new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, atlasPx, atlasPx), 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

// R9, R10, R45, R49: renders the grey snapshots of the chosen cameras into one square atlas PNG.
export async function captureAtlas(
  renderer: WebGLRenderer,
  model: LoadedModel,
  selection: SelectionResult,
  atlasSizePx: number,
  hooks: ProgressHooks = {},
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

  const layout = layoutAtlas(atlasSizePx, selection.selection.auxCameraIds.length);
  if (!layout.ok) return layout;
  const pixels = renderGreySnapshots(renderer, model.geometry, selection.cameras, layout.value.tiles, atlasSizePx, hooks);
  if (!pixels.ok) return pixels;
  let png: Blob;
  try {
    png = await encodePng(pixels.value, atlasSizePx);
  } catch (error) {
    return {
      ok: false,
      error: { code: 'internal', message: 'The atlas image could not be encoded.', detail: error instanceof Error ? error.message : String(error) },
    };
  }

  const cameras: CameraRecord[] = layout.value.tiles.map((placement) => ({
    ...selection.cameras[placement.cameraIndex]!,
    cropRect: placement.cropRect,
  }));
  return {
    ok: true,
    value: {
      png,
      cameras,
      atlas: {
        sizePx: atlasSizePx,
        cameraIds: cameras.map((camera) => camera.id),
        tilePx: { core: layout.value.tiles.slice(0, 6).map((placement) => placement.tile.size), aux: layout.value.auxTilePx },
      },
    },
  };
}

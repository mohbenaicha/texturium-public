import type { WebGLRenderer } from 'three';
import { engineFailure, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { CameraRecord, SnapshotOptions } from './captureTypes';
import { drawTileBorders } from './drawTileBorders';
import { encodePng } from './encodePng';
import type { SheetFit } from './layout/fitSheet';
import type { CanvasSize, FractionRect, TilePlacement } from './layout/layoutTypes';
import { renderGreySnapshots } from './renderGreySnapshots';

const FULL_SQUARE: FractionRect = { x: 0, y: 0, w: 1, h: 1 };

// One sheet to draw: its cameras in tile order, the silhouette boxes of the core cameras (an aux sheet has none: its tiles are the
// whole square frustum) and the fit that says where each tile goes.
export interface SheetToCapture {
  cameras: RigCameraRecord[];
  trims: FractionRect[];
  fit: SheetFit;
  kind: 'core' | 'aux';
  imageIndex: number; // this sheet's place in the set: recorded on every camera
}

export interface CapturedSheet {
  png: Blob;
  cameras: CameraRecord[]; // cropRect is a fraction of this sheet's image
  canvas: CanvasSize; // the canvas the model is asked for
  renderCanvas: CanvasSize; // the size of `png`
  kind: 'core' | 'aux';
  squarePx: number[]; // per camera, the side its full square frustum has at the scale of its tile
}

// Custom generation R11: renders the grey snapshots of a sheet's cameras into the tiles of `fit` on its canvas, with a border when asked.
export async function captureSheet(
  renderer: WebGLRenderer,
  model: LoadedModel,
  sheet: SheetToCapture,
  hooks: ProgressHooks = {},
  options: SnapshotOptions = {},
): Promise<Result<CapturedSheet>> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;
  const { cameras, trims, fit, kind, imageIndex } = sheet;
  const { renderCanvas } = fit;
  if (fit.tiles.length !== cameras.length || (kind === 'core' && trims.length !== cameras.length)) {
    return engineFailure('internal', 'The sheet has a different number of tiles than cameras.');
  }
  if (Math.max(renderCanvas.width, renderCanvas.height) > renderer.capabilities.maxTextureSize) {
    return engineFailure('atlas-size-unsupported', `The sheet is ${renderCanvas.width}x${renderCanvas.height}, more than this graphics card can draw.`);
  }
  const placements: TilePlacement[] = fit.tiles.map((tile, position) => {
    const trim = kind === 'core' ? trims[position]! : FULL_SQUARE;
    return { cameraIndex: position, content: tile.content, cropRect: tile.cropRect, trimRect: trim, window: trim, squarePx: tile.squarePx };
  });
  const pixels = renderGreySnapshots(renderer, model.geometry, cameras, placements, renderCanvas, hooks, options);
  if (!pixels.ok) return pixels;
  if (options.tileBorder === true) drawTileBorders(pixels.value, renderCanvas, placements.map((placement) => placement.content));
  let png: Blob;
  try {
    png = await encodePng(pixels.value, renderCanvas);
  } catch (error) {
    return engineFailure('internal', 'The sheet image could not be encoded.', error);
  }
  return {
    ok: true,
    value: {
      png,
      cameras: placements.map((placement) => ({ ...cameras[placement.cameraIndex]!, cropRect: placement.cropRect, trimRect: placement.trimRect, imageIndex })),
      canvas: fit.canvas,
      renderCanvas,
      kind,
      squarePx: placements.map((placement) => placement.squarePx),
    },
  };
}

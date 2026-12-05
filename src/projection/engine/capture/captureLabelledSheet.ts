import type { WebGLRenderer } from 'three';
import { engineFailure, type Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel } from '../model/modelTypes';
import { requireUvs } from '../model/requireUvs';
import type { RigCameraRecord } from '../rig/rigTypes';
import { MASK_ATLAS_BACKGROUND } from './captureTypes';
import { computeLabelledSheetLayout, type LabelledSheetLayout } from './layout/labelledSheetLayout';
import type { TilePlacement } from './layout/layoutTypes';
import { renderGreySnapshots } from './renderGreySnapshots';

/** The names written above the six core views, in camera order (engine R4: front, right, back, left, top, bottom). */
export const SHEET_LABELS: readonly string[] = ['front', 'right', 'back', 'left', 'top', 'bottom'];

const CORE_COUNT = 6;
const FULL_SQUARE = { x: 0, y: 0, w: 1, h: 1 };
const BAND_COLOUR = '#1c1c1c';
const TEXT_COLOUR = '#f0f0f0';

// The part of a 2D canvas context the label bands need, so a test can stand in for it.
type BandContext = Pick<CanvasRenderingContext2D, 'fillRect' | 'fillText' | 'fillStyle' | 'font' | 'textAlign' | 'textBaseline'>;

/** mask-generation R6: draws each view's name, light text centred on a dark band above its picture. */
export function paintLabelBands(context: BandContext, layout: LabelledSheetLayout, labels: readonly string[]): void {
  context.font = `${Math.round(layout.bandPx * 0.7)}px sans-serif`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  layout.cells.forEach((cell, index) => {
    context.fillStyle = BAND_COLOUR;
    context.fillRect(cell.band.x, cell.band.y, cell.band.w, cell.band.h);
    context.fillStyle = TEXT_COLOUR;
    context.fillText(labels[index] ?? '', cell.band.x + cell.band.w / 2, cell.band.y + cell.band.h / 2);
  });
}

/**
 * mask-generation R6: the picture the describe model sees: the six core views drawn unlit from the albedo picture as a 3 x 2 grid of equal square cells, each
 * with its name in a band above it, scaled so its longest side is at most `maxSidePx`. It is taken from the same cameras as the atlas and is not saved.
 */
export async function captureLabelledSheet(
  renderer: WebGLRenderer,
  model: LoadedModel,
  albedo: ImageBitmap,
  cameras: readonly RigCameraRecord[],
  labels: readonly string[],
  options: { maxSidePx: number },
  hooks: ProgressHooks = {},
): Promise<Result<Blob>> {
  const withUvs = requireUvs(model);
  if (!withUvs.ok) return withUvs;
  if (cameras.length !== CORE_COUNT || labels.length !== CORE_COUNT) return engineFailure('internal', 'The labelled sheet needs six cameras and six labels.');
  const layout = computeLabelledSheetLayout(options.maxSidePx);
  if (Math.max(layout.canvas.width, layout.canvas.height) > renderer.capabilities.maxTextureSize) {
    return engineFailure('atlas-size-unsupported', `The labelled sheet is ${layout.canvas.width}x${layout.canvas.height}, more than this graphics card can draw.`);
  }
  const placements: TilePlacement[] = layout.cells.map((cell, cameraIndex) => ({ cameraIndex, content: cell.content, cropRect: FULL_SQUARE, trimRect: FULL_SQUARE, window: FULL_SQUARE, squarePx: layout.cellPx }));
  const pixels = renderGreySnapshots(renderer, model.geometry, [...cameras], placements, layout.canvas, hooks, { style: { kind: 'albedo', image: albedo }, background: MASK_ATLAS_BACKGROUND });
  if (!pixels.ok) return pixels;
  try {
    const surface = new OffscreenCanvas(layout.canvas.width, layout.canvas.height);
    const context = surface.getContext('2d')!;
    context.putImageData(new ImageData(pixels.value as Uint8ClampedArray<ArrayBuffer>, layout.canvas.width, layout.canvas.height), 0, 0);
    paintLabelBands(context, layout, labels);
    return { ok: true, value: await surface.convertToBlob({ type: 'image/png' }) };
  } catch (error) {
    return engineFailure('internal', 'The labelled sheet could not be encoded.', error);
  }
}

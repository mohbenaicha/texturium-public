import { WebGLRenderer } from 'three';
import { captureSheet, type CapturedSheet, type SheetToCapture } from '../../src/projection/engine/capture/captureSheet';
import { measureTrimRects } from '../../src/projection/engine/capture/measureTrimRects';
import { fitAuxGrid, fitSheet, type SheetFit } from '../../src/projection/engine/capture/layout/fitSheet';
import type { CanvasSize, FractionRect, PixelRect } from '../../src/projection/engine/capture/layout/layoutTypes';
import { SNAPSHOT_BACKGROUND } from '../../src/projection/engine/capture/captureTypes';
import { ensureUvs } from '../../src/projection/engine/model/ensureUvs';
import { loadModel } from '../../src/projection/engine/model/loadModel';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import { chooseCameras } from '../../src/projection/engine/rig/chooseCameras';

const MODEL_FILE = 'kroot_elder_1model.glb';
const CANVASES: CanvasSize[] = [{ width: 1024, height: 1024 }, { width: 1024, height: 1536 }, { width: 1536, height: 1024 }, { width: 1536, height: 2048 }, { width: 2048, height: 1536 }];
const LONG_SIDE_PX = 1024;
const AUX_VIEWS = 12;
const BACKGROUND = [(SNAPSHOT_BACKGROUND >> 16) & 255, (SNAPSHOT_BACKGROUND >> 8) & 255, SNAPSHOT_BACKGROUND & 255];
const TOLERANCE = 3; // per channel, for "this pixel is the snapshot background"

export interface TileCheck {
  content: PixelRect; // where the fit says the tile goes, on the render canvas
  cropRectOfCamera: FractionRect; // what the captured camera record says
  cropRectOfFit: FractionRect;
  modelShare: number; // share of the tile's pixels that are not the background
  modelBox: { minX: number; minY: number; maxX: number; maxY: number } | null; // bounds of those pixels, relative to the tile
}

export interface SheetCapture {
  fitCanvas: CanvasSize;
  fitRenderCanvas: CanvasSize;
  arrangement: string;
  pngSize: CanvasSize;
  capturedRenderCanvas: CanvasSize;
  capturedCanvas: CanvasSize;
  kind: string;
  imageIndexes: number[];
  cameraNames: string[];
  squarePx: number[];
  fitSquarePx: number[];
  tiles: TileCheck[];
  modelPixelsOutsideTiles: number; // pixels that are not the background and lie in no tile
  tilesDiffer: boolean; // the pixels of the first two tiles are not the same (only asked when they have the same size)
}

export interface CaptureSheetSummary {
  errorCode?: string;
  twoTile?: SheetCapture;
  auxGrid?: SheetCapture;
  auxCount?: number;
}

async function readPixels(png: Blob): Promise<{ width: number; height: number; data: Uint8ClampedArray }> {
  const bitmap = await createImageBitmap(png, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  const { data } = context.getImageData(0, 0, bitmap.width, bitmap.height);
  const size = { width: bitmap.width, height: bitmap.height };
  bitmap.close();
  return { ...size, data };
}

const isBackground = (data: Uint8ClampedArray, at: number): boolean => BACKGROUND.every((value, channel) => Math.abs(data[at + channel]! - value) <= TOLERANCE);

function checkTile(image: { width: number; data: Uint8ClampedArray }, content: PixelRect, cameraCrop: FractionRect, fitCrop: FractionRect): TileCheck {
  let model = 0;
  let box: TileCheck['modelBox'] = null;
  for (let y = 0; y < content.h; y += 1) {
    for (let x = 0; x < content.w; x += 1) {
      if (isBackground(image.data, 4 * ((content.y + y) * image.width + content.x + x))) continue;
      model += 1;
      box = box ? { minX: Math.min(box.minX, x), minY: Math.min(box.minY, y), maxX: Math.max(box.maxX, x), maxY: Math.max(box.maxY, y) } : { minX: x, minY: y, maxX: x, maxY: y };
    }
  }
  return { content, cropRectOfCamera: cameraCrop, cropRectOfFit: fitCrop, modelShare: model / (content.w * content.h), modelBox: box };
}

async function inspect(sheet: CapturedSheet, fit: SheetFit, imageIndexes: number[]): Promise<SheetCapture> {
  const image = await readPixels(sheet.png);
  const tiles = fit.tiles.map((tile, position) => checkTile(image, tile.content, sheet.cameras[position]!.cropRect, tile.cropRect));
  let outside = 0;
  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      const inside = fit.tiles.some(({ content }) => x >= content.x && x < content.x + content.w && y >= content.y && y < content.y + content.h);
      if (!inside && !isBackground(image.data, 4 * (y * image.width + x))) outside += 1;
    }
  }
  let tilesDiffer = true;
  const [first, second] = fit.tiles;
  if (first && second && first.content.w === second.content.w && first.content.h === second.content.h) {
    tilesDiffer = false;
    for (let y = 0; y < first.content.h && !tilesDiffer; y += 1) {
      for (let x = 0; x < first.content.w; x += 1) {
        const a = 4 * ((first.content.y + y) * image.width + first.content.x + x);
        const b = 4 * ((second.content.y + y) * image.width + second.content.x + x);
        if (image.data[a] !== image.data[b] || image.data[a + 1] !== image.data[b + 1] || image.data[a + 2] !== image.data[b + 2]) {
          tilesDiffer = true;
          break;
        }
      }
    }
  }
  return {
    fitCanvas: fit.canvas,
    fitRenderCanvas: fit.renderCanvas,
    arrangement: fit.arrangement,
    pngSize: { width: image.width, height: image.height },
    capturedRenderCanvas: sheet.renderCanvas,
    capturedCanvas: sheet.canvas,
    kind: sheet.kind,
    imageIndexes,
    cameraNames: sheet.cameras.map((camera) => camera.name),
    squarePx: sheet.squarePx,
    fitSquarePx: fit.tiles.map((tile) => tile.squarePx),
    tiles,
    modelPixelsOutsideTiles: outside,
    tilesDiffer,
  };
}

async function loadFixtureModel(): Promise<LoadedModel | { errorCode: string }> {
  const loaded = await loadModel(await (await fetch(`/tests/fixtures/models/${MODEL_FILE}`)).arrayBuffer());
  if (!loaded.ok) return { errorCode: loaded.error.code };
  if (loaded.value.meshRecord.uvSource !== 'none') return loaded.value;
  const unwrapped = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  return unwrapped.ok ? unwrapped.value : { errorCode: unwrapped.error.code };
}

// Custom C3, R9-R11: captureSheet on the real GPU for a two-tile core sheet (front and right) and an aux-grid sheet. The summary says
// where the fit put each tile, what the sheet's cameras record, and what the grey render drew in and around every tile.
export async function captureSheetFixture(): Promise<CaptureSheetSummary> {
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const model = await loadFixtureModel();
    if ('errorCode' in model) return { errorCode: model.errorCode };
    const chosen = chooseCameras(renderer, model, { stopRule: 'count', count: AUX_VIEWS, maxAux: 30, extraCandidates: false, minAux: AUX_VIEWS });
    if (!chosen.ok) return { errorCode: chosen.error.code };
    const rigCameras = chosen.value.cameras;
    const trims = measureTrimRects(renderer, model.geometry, rigCameras);
    if (!trims.ok) return { errorCode: trims.error.code };

    const coreCameras = [rigCameras[0]!, rigCameras[1]!];
    const coreTrims = [trims.value[0]!, trims.value[1]!];
    const coreFit = fitSheet(coreTrims, CANVASES, LONG_SIDE_PX);
    if (!coreFit) return { errorCode: 'no-fit-core' };
    const core: SheetToCapture = { cameras: coreCameras, trims: coreTrims, fit: coreFit, kind: 'core', imageIndex: 0 };
    const capturedCore = await captureSheet(renderer, model, core);
    if (!capturedCore.ok) return { errorCode: capturedCore.error.code };

    const auxCameras = rigCameras.slice(6);
    const auxFit = fitAuxGrid(auxCameras.length, CANVASES, LONG_SIDE_PX);
    if (!auxFit) return { errorCode: 'no-fit-aux', auxCount: auxCameras.length };
    const aux: SheetToCapture = { cameras: auxCameras, trims: [], fit: auxFit, kind: 'aux', imageIndex: 1 };
    const capturedAux = await captureSheet(renderer, model, aux);
    if (!capturedAux.ok) return { errorCode: capturedAux.error.code };

    return {
      auxCount: auxCameras.length,
      twoTile: await inspect(capturedCore.value, coreFit, capturedCore.value.cameras.map((camera) => camera.imageIndex ?? -1)),
      auxGrid: await inspect(capturedAux.value, auxFit, capturedAux.value.cameras.map((camera) => camera.imageIndex ?? -1)),
    };
  } finally {
    renderer.dispose();
  }
}

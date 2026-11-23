import { WebGLRenderer } from 'three';
import { atlasSidePx, ensureUvs, loadModel, type AtlasRecord, type CameraRecord } from '../../src/projection/engine/index';
import { AllocationLedger } from '../../src/projection/engine/budget/allocationLedger';
import { computeTileRect } from '../../src/projection/engine/capture/layout/computeScaleUp';
import { accumulateAuxBase } from '../../src/projection/engine/reproject/accumulateAuxBase';
import { buildCoreResources } from '../../src/projection/engine/reproject/buildCoreResources';
import { readTextureAsFloats } from './auxBaseHarness';
import { createSession } from '../../src/projection/engine/session/createSession';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';
import type { ProjectionSetRecord } from '../../src/projection/engine/session/sessionTypes';
import { createDefaultLayerValues } from '../../src/projection/engine/weights/layerValues';
import type { TilePlacement } from '../../src/projection/engine/capture/layout/layoutTypes';
import { renderGreySnapshots } from '../../src/projection/engine/capture/renderGreySnapshots';
import { buildFillLayout } from './fillExperimentHarness';
import { imageSourceOfBlob } from './imageSourceOfBlob';
import { createSolidTileImage } from './solidTileImage';
import { renderView } from './trimExperimentHarness';

// Read-back proof for the aux fill: the same cameras are laid out twice, once by the fill pass (trimmed tiles of mixed sizes at
// shuffled places) and once as plain full-square tiles on a grid. The returned image is a position-sensitive pattern (red = x and
// green = y across the camera's full square frustum, blue = the camera), so a tile read at the wrong offset, size or place shows up
// in the colour. Both go through the real buildCoreResources and accumulateAuxBase; the aux bases must agree texel by texel.
const CORE_COUNT = 6;
const REFERENCE_SQUARE_PX = 330;
const REFERENCE_GRID_COLUMNS = 6;
const REFERENCE_CELL_PX = 340;
const EPSILON = 1e-7;
// The red byte changes by 255 / squarePx per pixel (about 0.6 to 1.5 per pixel for the 170 to 450 px aux squares at 2K), so the
// first run with a 3 px shift moved it by under 3 bytes, inside the agreement tolerance (99.83% within 3): too small a fault to
// tell. 10 px is 6 bytes or more.
const SHIFT_CONTROL_PX = 10;

const encodeSrgb = (linear: number): number => 255 * (linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055);

// A distinct, bright colour per camera: hues spread evenly round the wheel (sRGB bytes).
function hueColour(index: number, count: number): number[] {
  const hue = (index / count) * 6;
  const rise = Math.round(255 * (hue % 1));
  const fall = 255 - rise;
  const sector = Math.floor(hue);
  return [[255, rise, 0], [fall, 255, 0], [0, 255, rise], [0, fall, 255], [rise, 0, 255], [255, 0, fall]][sector]!;
}

// One image for all runs: each camera's crop rect (from the truth records) holds the pattern of its own square frustum.
async function createPatternImage(atlasPx: number, truth: CameraRecord[], squarePx: number[]): Promise<Blob> {
  const canvas = new OffscreenCanvas(atlasPx, atlasPx);
  const context = canvas.getContext('2d')!;
  context.fillStyle = '#303030';
  context.fillRect(0, 0, atlasPx, atlasPx);
  truth.forEach((camera, index) => {
    const x0 = Math.round(camera.cropRect.x * atlasPx);
    const y0 = Math.round(camera.cropRect.y * atlasPx);
    const w = Math.round(camera.cropRect.w * atlasPx);
    const h = Math.round(camera.cropRect.h * atlasPx);
    const rect = computeTileRect(camera.trimRect, squarePx[index]!);
    const tile = new ImageData(w, h);
    for (let py = 0; py < h; py += 1) {
      for (let px = 0; px < w; px += 1) {
        const at = 4 * (py * w + px);
        tile.data[at] = Math.round((255 * (rect.x + px + 0.5)) / squarePx[index]!);
        tile.data[at + 1] = Math.round((255 * (rect.y + py + 0.5)) / squarePx[index]!);
        tile.data[at + 2] = 30 + 7 * index;
        tile.data[at + 3] = 255;
      }
    }
    context.putImageData(tile, x0, y0);
  });
  return canvas.convertToBlob({ type: 'image/png' });
}

export interface AuxBaseComparison {
  coveredPctA: number;
  coveredPctB: number;
  coverageMismatchPctOfUnion: number;
  bothCovered: number;
  alphaRelDiffMean: number;
  alphaRelDiffP99: number;
  colourWithin3Pct: number; // of the texels both bases cover: largest channel difference, in sRGB bytes, at most 3
  colourDiffP99: number;
  colourDiffMax: number;
  redSpreadA: number; // spread of the red byte over the covered texels of A, to show the pattern really is in the base
}

function compareAuxBases(a: Float32Array, b: Float32Array): AuxBaseComparison {
  const texels = a.length / 4;
  let coveredA = 0;
  let coveredB = 0;
  let union = 0;
  let mismatch = 0;
  const alphaDiffs: number[] = [];
  const colourDiffs: number[] = [];
  let redMin = 255;
  let redMax = 0;
  for (let i = 0; i < texels; i += 1) {
    const alphaA = a[i * 4 + 3]!;
    const alphaB = b[i * 4 + 3]!;
    const hasA = alphaA > EPSILON;
    const hasB = alphaB > EPSILON;
    if (hasA) coveredA += 1;
    if (hasB) coveredB += 1;
    if (hasA || hasB) union += 1;
    if (hasA !== hasB) mismatch += 1;
    if (hasA) {
      const red = encodeSrgb(a[i * 4]! / alphaA);
      redMin = Math.min(redMin, red);
      redMax = Math.max(redMax, red);
    }
    if (!hasA || !hasB) continue;
    alphaDiffs.push(Math.abs(alphaA - alphaB) / Math.max(alphaA, alphaB));
    let worst = 0;
    for (let channel = 0; channel < 3; channel += 1) worst = Math.max(worst, Math.abs(encodeSrgb(a[i * 4 + channel]! / alphaA) - encodeSrgb(b[i * 4 + channel]! / alphaB)));
    colourDiffs.push(worst);
  }
  const percentile = (values: number[], share: number) => (values.length === 0 ? 0 : [...values].sort((x, y) => x - y)[Math.min(values.length - 1, Math.floor(share * values.length))]!);
  return {
    coveredPctA: (100 * coveredA) / texels,
    coveredPctB: (100 * coveredB) / texels,
    coverageMismatchPctOfUnion: union === 0 ? 0 : (100 * mismatch) / union,
    bothCovered: colourDiffs.length,
    alphaRelDiffMean: alphaDiffs.length === 0 ? 0 : alphaDiffs.reduce((sum, value) => sum + value, 0) / alphaDiffs.length,
    alphaRelDiffP99: percentile(alphaDiffs, 0.99),
    colourWithin3Pct: colourDiffs.length === 0 ? 0 : (100 * colourDiffs.filter((value) => value <= 3).length) / colourDiffs.length,
    colourDiffP99: percentile(colourDiffs, 0.99),
    colourDiffMax: colourDiffs.reduce((largest, value) => Math.max(largest, value), 0),
    redSpreadA: redMax - redMin,
  };
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  for (let start = 0; start < bytes.length; start += 0x8000) binary += String.fromCharCode(...bytes.subarray(start, start + 0x8000));
  return btoa(binary);
}

// The aux base as a picture in UV space: the weighted mean colour where any aux view landed, dark grey elsewhere (rows flipped,
// the read-back starts at the bottom row).
async function auxBaseToPng(pixels: Float32Array, sizePx: number): Promise<string> {
  const canvas = new OffscreenCanvas(sizePx, sizePx);
  const image = new ImageData(sizePx, sizePx);
  for (let y = 0; y < sizePx; y += 1) {
    for (let x = 0; x < sizePx; x += 1) {
      const from = 4 * ((sizePx - 1 - y) * sizePx + x);
      const to = 4 * (y * sizePx + x);
      const alpha = pixels[from + 3]!;
      for (let channel = 0; channel < 3; channel += 1) image.data[to + channel] = alpha > EPSILON ? encodeSrgb(pixels[from + channel]! / alpha) : 48;
      image.data[to + 3] = 255;
    }
  }
  canvas.getContext('2d')!.putImageData(image, 0, 0);
  return blobToBase64(await canvas.convertToBlob({ type: 'image/png' }));
}

interface AuxBaseRead {
  pixels: Float32Array;
  skipped: boolean[];
  sizePx: number;
}

async function readAuxBase(renderer: WebGLRenderer, geometry: import('three').BufferGeometry, cameras: CameraRecord[], atlas: AtlasRecord, image: Blob): Promise<AuxBaseRead | string> {
  const ledger = new AllocationLedger();
  const images = await imageSourceOfBlob(image);
  const core = await buildCoreResources(renderer, geometry, cameras, images, [atlas], ledger);
  if (!core.ok) return `core: ${core.error.message}`;
  const aux = await accumulateAuxBase(renderer, geometry, core.value, cameras.slice(CORE_COUNT), [atlas], images, ledger);
  if (!aux.ok) {
    core.value.dispose();
    return `aux: ${aux.error.message}`;
  }
  const result = { pixels: readTextureAsFloats(renderer, aux.value.target.texture, aux.value.sizePx), skipped: aux.value.views.map((view) => view.skipped), sizePx: aux.value.sizePx };
  aux.value.dispose();
  core.value.dispose();
  return result;
}

// The real thing: a session on the fill layout and the returned image, then session.bake (aux + core + fill + dilation), as a PNG.
async function bakeThroughSession(
  renderer: WebGLRenderer,
  model: LoadedModel,
  cameras: CameraRecord[],
  placements: TilePlacement[],
  atlas: AtlasRecord,
  image: Blob,
  bakePx: number,
  greyAtlas: Uint8ClampedArray,
): Promise<{ bake: string; projectedAtlas: string; silhouetteMismatchPct: number }> {
  const bitmap = await createImageBitmap(image);
  const set: ProjectionSetRecord = { id: 'set-1', atlases: [atlas], cameras, layerValues: createDefaultLayerValues() };
  const opened = await createSession(renderer, model, set, bitmap, [], {});
  if (!opened.ok) throw new Error(`session: ${opened.error.message}`);
  const baked = await opened.value.bake({ sizePx: bakePx, fill: true });
  if (!baked.ok) throw new Error(`bake: ${baked.error.message}`);
  const flipped = new ImageData(bakePx, bakePx);
  for (let y = 0; y < bakePx; y += 1) flipped.data.set(baked.value.pixels.subarray((bakePx - 1 - y) * bakePx * 4, (bakePx - y) * bakePx * 4), y * bakePx * 4);
  const canvas = new OffscreenCanvas(bakePx, bakePx);
  canvas.getContext('2d')!.putImageData(flipped, 0, 0);

  // The snapshot view: the model textured with the bake, rendered from the same cameras into the same tiles as the grey atlas.
  const atlasSide = atlasSidePx(atlas);
  const atlasCanvas = new OffscreenCanvas(atlasSide, atlasSide);
  const atlasContext = atlasCanvas.getContext('2d')!;
  atlasContext.fillStyle = '#303030';
  atlasContext.fillRect(0, 0, atlasSide, atlasSide);
  placements.forEach((tile, index) => {
    const { x, y, w, h } = tile.content;
    const pixels = renderView(renderer, model.geometry, cameras[index]!, tile.window, w, h, 'textured', { pixels: new Uint8Array(baked.value.pixels), sizePx: bakePx });
    atlasContext.putImageData(new ImageData(new Uint8ClampedArray(pixels), w, h), x, y);
  });
  const projected = atlasContext.getImageData(0, 0, atlasSide, atlasSide).data;
  // The grey atlas has a #303030 background; the textured render clears to black. Every unique colour has a channel at 255 or close.
  const isGreyModel = (data: Uint8ClampedArray, at: number) => Math.abs(data[at]! - 48) > 6 || Math.abs(data[at + 1]! - 48) > 6 || Math.abs(data[at + 2]! - 48) > 6;
  const isColourModel = (data: Uint8ClampedArray, at: number) => Math.max(data[at]!, data[at + 1]!, data[at + 2]!) > 24;
  let union = 0;
  let mismatch = 0;
  for (const tile of placements) {
    for (let y = tile.content.y; y < tile.content.y + tile.content.h; y += 1) {
      for (let x = tile.content.x; x < tile.content.x + tile.content.w; x += 1) {
        const at = 4 * (y * atlasSide + x);
        const grey = isGreyModel(greyAtlas, at);
        const colour = isColourModel(projected, at);
        if (grey || colour) union += 1;
        if (grey !== colour) mismatch += 1;
      }
    }
  }
  opened.value.dispose();
  bitmap.close();
  return {
    bake: await blobToBase64(await canvas.convertToBlob({ type: 'image/png' })),
    projectedAtlas: await blobToBase64(await atlasCanvas.convertToBlob({ type: 'image/png' })),
    silhouetteMismatchPct: union === 0 ? 0 : (100 * mismatch) / union,
  };
}

export interface FillRoundTripReport {
  ok: boolean;
  errorMessage?: string;
  tileCount?: number;
  fillPlaced?: number;
  skippedMatches?: boolean;
  skippedCount?: number;
  fillVsReference?: AuxBaseComparison;
  shiftedCropVsReference?: AuxBaseComparison; // negative control: every aux crop rect read SHIFT_CONTROL_PX to the right
  ignoredTrimVsReference?: AuxBaseComparison; // negative control: the aux trim rects read as the full square
  images?: { patternImage: string; fillAuxBase: string; referenceAuxBase: string; ignoredTrimAuxBase: string; fillBake: string; fillProjectedAtlas: string } | undefined;
  silhouetteMismatchPct?: number | undefined; // grey snapshot vs the model textured with the bake, same cameras and tiles: share of model pixels (union) that differ // base64 PNGs, only when asked for
}

export async function runFillRoundTrip(fileName: string, atlasPx: number, requiredGainPct: number, withImages = false): Promise<FillRoundTripReport> {
  const bytes = await (await fetch(`/tests/fixtures/models/${fileName}`)).arrayBuffer();
  const loaded = await loadModel(bytes);
  if (!loaded.ok) return { ok: false, errorMessage: loaded.error.message };
  const withUvs = await ensureUvs(loaded.value, { resolution: 2048, paddingTexels: 3 });
  if (!withUvs.ok) return { ok: false, errorMessage: withUvs.error.message };
  const renderer = new WebGLRenderer({ canvas: document.createElement('canvas') });
  try {
    const built = buildFillLayout(renderer, withUvs.value, atlasPx, requiredGainPct);
    if (!built.ok) return { ok: false, errorMessage: built.error.message };
    const { placements, cameras: picked } = built.value;
    const geometry = withUvs.value.geometry;

    const fillCameras: CameraRecord[] = placements.map((tile) => ({ ...picked[tile.cameraIndex]!, cropRect: tile.cropRect, trimRect: tile.trimRect, imageIndex: 0 }));
    const fillAtlas: AtlasRecord = {
      canvas: { width: atlasPx, height: atlasPx },
      kind: 'core',
      cameraIds: fillCameras.map((camera) => camera.id),
      squarePx: placements.map((tile) => tile.squarePx),
      layout: 'trimmed',
      shrinkShare: 0,
      droppedAuxIds: [],
    };
    const referenceCameras: CameraRecord[] = fillCameras.map((camera, index) => ({
      ...camera,
      trimRect: { x: 0, y: 0, w: 1, h: 1 },
      cropRect: {
        x: ((index % REFERENCE_GRID_COLUMNS) * REFERENCE_CELL_PX + 4) / atlasPx,
        y: (Math.floor(index / REFERENCE_GRID_COLUMNS) * REFERENCE_CELL_PX + 4) / atlasPx,
        w: REFERENCE_SQUARE_PX / atlasPx,
        h: REFERENCE_SQUARE_PX / atlasPx,
      },
    }));
    const referenceAtlas: AtlasRecord = { ...fillAtlas, squarePx: fillCameras.map(() => REFERENCE_SQUARE_PX) };
    if (Math.ceil(fillCameras.length / REFERENCE_GRID_COLUMNS) * REFERENCE_CELL_PX + 4 > atlasPx) return { ok: false, errorMessage: 'the reference grid does not fit the atlas' };

    const fillImage = await createPatternImage(atlasPx, fillCameras, fillAtlas.squarePx);
    const referenceImage = await createPatternImage(atlasPx, referenceCameras, referenceAtlas.squarePx);
    const shiftedCameras = fillCameras.map((camera, index) => (index < CORE_COUNT ? camera : { ...camera, cropRect: { ...camera.cropRect, x: camera.cropRect.x + SHIFT_CONTROL_PX / atlasPx } }));
    const ignoredTrimCameras = fillCameras.map((camera, index) => (index < CORE_COUNT ? camera : { ...camera, trimRect: { x: 0, y: 0, w: 1, h: 1 } }));

    const fill = await readAuxBase(renderer, geometry, fillCameras, fillAtlas, fillImage);
    const reference = await readAuxBase(renderer, geometry, referenceCameras, referenceAtlas, referenceImage);
    const shifted = await readAuxBase(renderer, geometry, shiftedCameras, fillAtlas, fillImage);
    const ignoredTrim = await readAuxBase(renderer, geometry, ignoredTrimCameras, fillAtlas, fillImage);
    if (typeof fill === 'string') return { ok: false, errorMessage: fill };
    if (typeof reference === 'string') return { ok: false, errorMessage: reference };
    if (typeof shifted === 'string') return { ok: false, errorMessage: shifted };
    if (typeof ignoredTrim === 'string') return { ok: false, errorMessage: ignoredTrim };
    const fillRun = fill;
    const referenceRun = reference;
    const shiftedRun = shifted;
    const ignoredRun = ignoredTrim;

    // The picture: one unique solid colour per camera goes through the real session bake, and the model textured with that bake is
    // rendered from the same cameras into the same tiles as the grey snapshot atlas; the two must have the same silhouettes.
    const uniqueColours = fillCameras.map((_, index) => hueColour(index, fillCameras.length));
    const greySnapshot = withImages ? renderGreySnapshots(renderer, geometry, picked, placements, atlasPx, {}) : undefined;
    if (greySnapshot && !greySnapshot.ok) return { ok: false, errorMessage: greySnapshot.error.message };
    const fillBake =
      withImages && greySnapshot?.ok
        ? await bakeThroughSession(renderer, withUvs.value, fillCameras, placements, fillAtlas, await createSolidTileImage(atlasPx, fillCameras, uniqueColours), 2048, greySnapshot.value)
        : undefined;
    return {
      ok: true,
      tileCount: placements.length,
      fillPlaced: built.value.fillSides.length,
      skippedMatches: JSON.stringify(fillRun.skipped) === JSON.stringify(referenceRun.skipped),
      skippedCount: fillRun.skipped.filter(Boolean).length,
      fillVsReference: compareAuxBases(fillRun.pixels, referenceRun.pixels),
      shiftedCropVsReference: compareAuxBases(shiftedRun.pixels, referenceRun.pixels),
      ignoredTrimVsReference: compareAuxBases(ignoredRun.pixels, referenceRun.pixels),
      silhouetteMismatchPct: fillBake?.silhouetteMismatchPct,
      images: fillBake
        ? {
            patternImage: await blobToBase64(fillImage),
            fillAuxBase: await auxBaseToPng(fillRun.pixels, fillRun.sizePx),
            referenceAuxBase: await auxBaseToPng(referenceRun.pixels, referenceRun.sizePx),
            ignoredTrimAuxBase: await auxBaseToPng(ignoredRun.pixels, ignoredRun.sizePx),
            fillBake: fillBake.bake,
            fillProjectedAtlas: fillBake.projectedAtlas,
          }
        : undefined,
    };
  } finally {
    renderer.dispose();
  }
}

import type { CanvasSize, FractionRect, PixelRect } from './layoutTypes';

// Custom generation R9-R11: where the tiles of one sheet go. The sheet's canvases (what the image model can return) come from the caller;
// this file owns the geometry: arrangement, scale and placement. Pure; the standard atlas keeps its own layout (layoutAtlas).

export interface SheetTrim {
  w: number; // the camera's silhouette box as fractions of its square frustum
  h: number;
}

export interface SheetTile {
  index: number; // position in the tiles given
  content: PixelRect; // on the render canvas
  cropRect: FractionRect; // content as a fraction of the sheet
  squarePx: number; // the side the full square frustum has at the scale of this tile
}

export interface SheetFit {
  canvas: CanvasSize; // the model canvas chosen
  renderCanvas: CanvasSize; // the same shape with the long side at the snapshot size
  arrangement: 'row' | 'column' | 'rows' | 'grid';
  rowCounts: number[]; // tiles per row, top to bottom
  tiles: SheetTile[];
  coverage: number; // tile area / canvas area
}

const EPSILON = 1e-9;
const DEFAULT_GAP_PX = 1; // engine R49: each tile is grown by the gap on every side

// R12: the render canvas has the canvas shape and the asked long side, but is never larger than the model canvas itself.
function scaleToLongSide(canvas: CanvasSize, longSidePx: number): CanvasSize {
  const factor = Math.min(1, longSidePx / Math.max(canvas.width, canvas.height));
  return { width: Math.max(1, Math.round(canvas.width * factor)), height: Math.max(1, Math.round(canvas.height * factor)) };
}

// Rows of near-equal counts: `rows` rows, the first ones one longer when n does not divide.
function splitNearEqual(count: number, rows: number): number[] {
  const base = Math.floor(count / rows);
  const extra = count % rows;
  return Array.from({ length: rows }, (_, row) => base + (row < extra ? 1 : 0));
}

// The arrangements tried for n tiles: a row, a column, and for 4 to 6 tiles two or three rows of near-equal counts.
function listRowCounts(count: number): number[][] {
  const options: number[][] = [[count]];
  if (count > 1) options.push(Array<number>(count).fill(1));
  if (count >= 4) options.push(splitNearEqual(count, 2));
  if (count >= 5) options.push(splitNearEqual(count, 3));
  return options;
}

function nameArrangement(rowCounts: number[]): SheetFit['arrangement'] {
  if (rowCounts.length === 1) return 'row';
  return rowCounts.every((count) => count === 1) ? 'column' : 'rows';
}

interface Candidate {
  fit: SheetFit;
  modelPixels: number;
}

// Tiles of the given size (px) laid in rows, each tile grown by the gap, the block centred on the render canvas.
function placeRows(sizes: { w: number; h: number }[], rowCounts: number[], render: CanvasSize, gapPx: number): PixelRect[] | null {
  const rows: { indices: number[]; width: number; height: number }[] = [];
  let next = 0;
  for (const count of rowCounts) {
    const indices = Array.from({ length: count }, (_, i) => next + i);
    next += count;
    rows.push({
      indices,
      width: indices.reduce((sum, i) => sum + sizes[i]!.w + 2 * gapPx, 0),
      height: Math.max(...indices.map((i) => sizes[i]!.h)) + 2 * gapPx,
    });
  }
  const totalHeight = rows.reduce((sum, row) => sum + row.height, 0);
  if (Math.max(...rows.map((row) => row.width)) > render.width || totalHeight > render.height) return null;
  const rects: PixelRect[] = new Array(sizes.length);
  let top = Math.floor((render.height - totalHeight) / 2);
  for (const row of rows) {
    let left = Math.floor((render.width - row.width) / 2);
    for (const i of row.indices) {
      const { w, h } = sizes[i]!;
      rects[i] = { x: left + gapPx, y: top + gapPx + Math.floor((row.height - 2 * gapPx - h) / 2), w, h };
      left += w + 2 * gapPx;
    }
    top += row.height;
  }
  return rects;
}

function buildTiles(rects: PixelRect[], squarePx: number[], render: CanvasSize): SheetTile[] {
  return rects.map((content, index) => ({
    index,
    content,
    squarePx: squarePx[index]!,
    cropRect: { x: content.x / render.width, y: content.y / render.height, w: content.w / render.width, h: content.h / render.height },
  }));
}

// Better when it covers more of the canvas; ties go to the canvas nearest 1:1, then to the one with fewer model pixels.
function isBetter(candidate: Candidate, best: Candidate | null): boolean {
  if (!best) return true;
  const gain = candidate.fit.coverage - best.fit.coverage;
  if (Math.abs(gain) > EPSILON) return gain > 0;
  const skew = (fit: SheetFit) => Math.abs(Math.log(fit.canvas.width / fit.canvas.height));
  const skewGain = skew(best.fit) - skew(candidate.fit);
  if (Math.abs(skewGain) > EPSILON) return skewGain > 0;
  return candidate.modelPixels < best.modelPixels;
}

// R9, R11: the tiles keep the aspect of their trims and share one scale (the biggest that fits). Every arrangement is tried on every canvas;
// the one that covers the most of its canvas wins. Null when there is no tile, no canvas, or nothing fits.
export function fitSheet(trims: readonly SheetTrim[], canvases: readonly CanvasSize[], longSidePx: number, gapPx = DEFAULT_GAP_PX): SheetFit | null {
  if (trims.length === 0) return null;
  let best: Candidate | null = null;
  for (const canvas of canvases) {
    const render = scaleToLongSide(canvas, longSidePx);
    for (const rowCounts of listRowCounts(trims.length)) {
      const candidate = tryArrangement(trims, rowCounts, canvas, render, gapPx);
      if (candidate && isBetter(candidate, best)) best = candidate;
    }
  }
  return best?.fit ?? null;
}

function tryArrangement(trims: readonly SheetTrim[], rowCounts: number[], canvas: CanvasSize, render: CanvasSize, gapPx: number): Candidate | null {
  let next = 0;
  let widest = 0;
  let tallest = 0;
  for (const count of rowCounts) {
    const row = trims.slice(next, next + count);
    next += count;
    widest = Math.max(widest, row.reduce((sum, trim) => sum + trim.w, 0));
    tallest += Math.max(...row.map((trim) => trim.h));
  }
  const widestCount = Math.max(...rowCounts);
  const scale = Math.min((render.width - 2 * gapPx * widestCount) / widest, (render.height - 2 * gapPx * rowCounts.length) / tallest);
  if (!(scale > 0)) return null;
  const sizes = trims.map((trim) => ({ w: Math.max(1, Math.floor(scale * trim.w)), h: Math.max(1, Math.floor(scale * trim.h)) }));
  const rects = placeRows(sizes, rowCounts, render, gapPx);
  if (!rects) return null;
  const area = sizes.reduce((sum, size) => sum + size.w * size.h, 0);
  const tiles = buildTiles(rects, trims.map(() => Math.max(1, Math.round(scale))), render); // whole pixels, as the set record keeps them
  return {
    modelPixels: canvas.width * canvas.height,
    fit: { canvas: { ...canvas }, renderCanvas: render, arrangement: nameArrangement(rowCounts), rowCounts, tiles, coverage: area / (render.width * render.height) },
  };
}

// R10: `count` square tiles (the auxiliary views, untrimmed) on a grid; columns, rows and canvas are chosen for the largest tiles, none dropped.
export function fitAuxGrid(count: number, canvases: readonly CanvasSize[], longSidePx: number, gapPx = DEFAULT_GAP_PX): SheetFit | null {
  if (!Number.isInteger(count) || count < 1) return null;
  let best: Candidate | null = null;
  let bestEmpty = Infinity;
  for (const canvas of canvases) {
    const render = scaleToLongSide(canvas, longSidePx);
    for (let columns = 1; columns <= count; columns += 1) {
      const rows = Math.ceil(count / columns);
      const side = Math.floor(Math.min((render.width - 2 * gapPx * columns) / columns, (render.height - 2 * gapPx * rows) / rows));
      if (side < 1) continue;
      const rowCounts = Array.from({ length: rows }, (_, row) => (row < rows - 1 ? columns : count - columns * (rows - 1)));
      const rects = placeRows(Array.from({ length: count }, () => ({ w: side, h: side })), rowCounts, render, gapPx);
      if (!rects) continue;
      const candidate: Candidate = {
        modelPixels: canvas.width * canvas.height,
        fit: { canvas: { ...canvas }, renderCanvas: render, arrangement: 'grid', rowCounts, tiles: buildTiles(rects, rects.map(() => side), render), coverage: (count * side * side) / (render.width * render.height) },
      };
      const empty = columns * rows - count;
      const sameCoverage = best !== null && Math.abs(candidate.fit.coverage - best.fit.coverage) <= EPSILON;
      const sameCanvas = best !== null && best.fit.canvas.width === canvas.width && best.fit.canvas.height === canvas.height;
      // On the same canvas and the same tile size: fewer empty cells, then more columns (a wider grid reads better).
      if (sameCoverage && sameCanvas ? empty < bestEmpty : isBetter(candidate, best)) {
        best = candidate;
        bestEmpty = empty;
      }
    }
  }
  return best?.fit ?? null;
}

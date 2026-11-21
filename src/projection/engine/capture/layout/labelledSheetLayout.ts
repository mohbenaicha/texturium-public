import type { CanvasSize, PixelRect } from './layoutTypes';

/** The largest side one view of the labelled sheet is drawn at: the describe model gains nothing from more. */
export const LABELLED_SHEET_CELL_MAX_PX = 1024;
const MIN_CELL_PX = 64;
const COLUMNS = 3;
const ROWS = 2;
const BAND_SHARE = 0.09; // the label band's height as a share of a cell's side
const MIN_BAND_PX = 14;

export interface LabelledSheetCell {
  band: PixelRect; // where the view's name is written
  content: PixelRect; // where the view is drawn
}

export interface LabelledSheetLayout {
  canvas: CanvasSize;
  cellPx: number; // the side of each square view
  bandPx: number; // the height of each label band
  cells: LabelledSheetCell[]; // six, row by row: left to right, then down
}

const bandFor = (cellPx: number): number => Math.max(MIN_BAND_PX, Math.round(cellPx * BAND_SHARE));

/** mask-generation R6: the 3 x 2 grid of equal square views, each with a label band above it, scaled so the longest side is at most `maxSidePx`. */
export function computeLabelledSheetLayout(maxSidePx: number): LabelledSheetLayout {
  let cellPx = Math.max(MIN_CELL_PX, Math.min(LABELLED_SHEET_CELL_MAX_PX, Math.floor(maxSidePx / COLUMNS)));
  while (cellPx > MIN_CELL_PX && ROWS * (cellPx + bandFor(cellPx)) > maxSidePx) cellPx -= 1;
  const bandPx = bandFor(cellPx);
  const cells: LabelledSheetCell[] = Array.from({ length: COLUMNS * ROWS }, (_, index) => {
    const x = (index % COLUMNS) * cellPx;
    const top = Math.floor(index / COLUMNS) * (cellPx + bandPx);
    return { band: { x, y: top, w: cellPx, h: bandPx }, content: { x, y: top + bandPx, w: cellPx, h: cellPx } };
  });
  return { canvas: { width: COLUMNS * cellPx, height: ROWS * (cellPx + bandPx) }, cellPx, bandPx, cells };
}

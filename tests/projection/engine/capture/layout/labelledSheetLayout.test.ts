import { describe, expect, it } from 'vitest';
import { computeLabelledSheetLayout, LABELLED_SHEET_CELL_MAX_PX } from '../../../../../src/projection/engine/capture/layout/labelledSheetLayout';

describe('computeLabelledSheetLayout (mask-generation R6)', () => {
  it('mask-generation R6 six equal square cells in a 3 x 2 grid, front, right, back left to right, then left, top, bottom', () => {
    const layout = computeLabelledSheetLayout(1536);
    expect(layout.cells).toHaveLength(6);
    const columns = layout.cells.map((cell) => cell.content.x / layout.cellPx);
    const rows = layout.cells.map((cell) => Math.round(cell.band.y / (layout.cellPx + layout.bandPx)));
    expect(columns).toEqual([0, 1, 2, 0, 1, 2]);
    expect(rows).toEqual([0, 0, 0, 1, 1, 1]);
    for (const cell of layout.cells) {
      expect(cell.content.w).toBe(layout.cellPx);
      expect(cell.content.h).toBe(layout.cellPx);
      expect(cell.band).toEqual({ x: cell.content.x, y: cell.content.y - layout.bandPx, w: layout.cellPx, h: layout.bandPx }); // the name sits right above its picture
    }
  });

  it('mask-generation R6 the canvas holds three cells across and two bands plus two cells down, and never exceeds the limit', () => {
    for (const limit of [512, 1024, 2048, 4096]) {
      const layout = computeLabelledSheetLayout(limit);
      expect(layout.canvas).toEqual({ width: 3 * layout.cellPx, height: 2 * (layout.cellPx + layout.bandPx) });
      expect(Math.max(layout.canvas.width, layout.canvas.height)).toBeLessThanOrEqual(limit);
    }
  });

  it('mask-generation R6 the sheet is scaled down to the limit and a cell is never larger than the cap', () => {
    expect(computeLabelledSheetLayout(1024).cellPx).toBe(341);
    expect(computeLabelledSheetLayout(100000).cellPx).toBe(LABELLED_SHEET_CELL_MAX_PX);
  });

  it('mask-generation R6 the cells do not overlap each other or the bands', () => {
    const layout = computeLabelledSheetLayout(2048);
    const rects = layout.cells.flatMap((cell) => [cell.band, cell.content]);
    for (let a = 0; a < rects.length; a += 1) {
      for (let b = a + 1; b < rects.length; b += 1) {
        const [p, q] = [rects[a]!, rects[b]!];
        const apart = p.x + p.w <= q.x || q.x + q.w <= p.x || p.y + p.h <= q.y || q.y + q.h <= p.y;
        expect(apart).toBe(true);
      }
    }
  });
});

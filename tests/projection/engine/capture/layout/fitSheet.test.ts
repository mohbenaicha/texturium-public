import { describe, expect, it } from 'vitest';
import { fitAuxGrid, fitSheet } from '../../../../../src/projection/engine/capture/layout/fitSheet';
import type { CanvasSize, PixelRect } from '../../../../../src/projection/engine/capture/layout/layoutTypes';

const overlaps = (a: PixelRect, b: PixelRect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const canvas = (width: number, height: number): CanvasSize => ({ width, height });
const ratio = (fit: { canvas: CanvasSize }) => fit.canvas.width / fit.canvas.height;
const OPENAI_LIKE = [canvas(1024, 1024), canvas(1024, 1536), canvas(1536, 1024), canvas(512, 1024), canvas(768, 1024), canvas(1024, 768)];
const SQUARE_ONLY = [canvas(1024, 1024)];

// Trim sizes are fractions of the camera square: a person seen from the front is tall and thin.
const TALL = { w: 0.3, h: 0.9 };
const THIN_SIDE = { w: 0.2, h: 0.9 };

describe('fitSheet square side', () => {
  it('custom R24 the square side of every tile is a whole number of pixels, so the set record can keep it', () => {
    const fit = fitSheet([TALL, THIN_SIDE, TALL], [canvas(1024, 1536)], 1024)!;
    for (const tile of fit.tiles) expect(Number.isInteger(tile.squarePx) && tile.squarePx >= 1).toBe(true);
  });
});

describe('fitSheet canvas choice', () => {
  it('custom R9 one tall tile gets a portrait canvas where the model offers one', () => {
    const fit = fitSheet([TALL], OPENAI_LIKE, 1024)!;
    expect(ratio(fit)).toBeLessThan(0.6);
    expect(fit.canvas).toEqual(canvas(512, 1024));
  });

  it('custom R9 one tall tile gets 2:3 when that is the narrowest the model offers', () => {
    const fit = fitSheet([TALL], [canvas(1024, 1024), canvas(1024, 1536), canvas(1536, 1024)], 1024)!;
    expect(fit.canvas).toEqual(canvas(1024, 1536));
  });

  it('custom R9 two tall tiles go side by side on a squarish canvas', () => {
    const fit = fitSheet([{ w: 0.4, h: 0.8 }, { w: 0.4, h: 0.8 }], OPENAI_LIKE, 1024)!;
    expect(fit.arrangement).toBe('row');
    expect(fit.canvas).toEqual(canvas(1024, 1024));
  });

  it('custom R9 two thin side tiles go side by side on a tall narrow canvas', () => {
    const fit = fitSheet([THIN_SIDE, THIN_SIDE], OPENAI_LIKE, 1024)!;
    expect(fit.arrangement).toBe('row');
    expect(fit.canvas).toEqual(canvas(512, 1024));
    expect(fit.tiles[0]!.content.x).toBeLessThan(fit.tiles[1]!.content.x);
  });

  it('custom R9 a model with only a square canvas gets 1:1', () => {
    expect(fitSheet([TALL], SQUARE_ONLY, 1024)!.canvas).toEqual(canvas(1024, 1024));
  });

  it('custom R9 equal coverage goes to the aspect nearest 1:1, then to fewer pixels', () => {
    const square = { w: 0.5, h: 0.5 };
    expect(fitSheet([square], [canvas(1000, 1000), canvas(1000, 500)], 1000)!.canvas).toEqual(canvas(1000, 1000));
    expect(fitSheet([square], [canvas(2000, 2000), canvas(1000, 1000)], 1000)!.canvas).toEqual(canvas(1000, 1000));
  });

  it('custom R9 is deterministic and reports no fit for no tiles or no canvas', () => {
    const first = fitSheet([TALL, THIN_SIDE], OPENAI_LIKE, 1024)!;
    const second = fitSheet([{ ...TALL }, { ...THIN_SIDE }], [...OPENAI_LIKE].reverse(), 1024)!;
    expect(second).toEqual(first);
    expect(first.tiles).toHaveLength(2);
    expect(fitSheet([TALL], [], 1024)).toBeNull();
    expect(fitSheet([], OPENAI_LIKE, 1024)).toBeNull();
  });

  it('custom R9 the render canvas has the long side asked for and the same shape', () => {
    const fit = fitSheet([TALL], [canvas(1024, 1536)], 768)!;
    expect(fit.renderCanvas).toEqual(canvas(512, 768));
  });

  it('custom R12 the render canvas is never larger than the model canvas, for a sheet and for an aux grid', () => {
    expect(fitSheet([TALL], [canvas(1024, 1024)], 2048)!.renderCanvas).toEqual(canvas(1024, 1024));
    expect(fitSheet([TALL], [canvas(1024, 1536)], 2048)!.renderCanvas).toEqual(canvas(1024, 1536));
    expect(fitAuxGrid(12, [canvas(1024, 1024)], 2048)!.renderCanvas).toEqual(canvas(1024, 1024));
  });
});

describe('fitSheet placement', () => {
  const trims = [{ w: 0.5, h: 0.9 }, { w: 0.3, h: 0.9 }, { w: 0.6, h: 0.5 }, { w: 0.3, h: 0.9 }, { w: 0.4, h: 0.4 }, { w: 0.4, h: 0.4 }];

  it('custom R11 none is dropped, none overlaps, all lie inside the canvas', () => {
    for (const count of [1, 2, 3, 4, 5, 6]) {
      const fit = fitSheet(trims.slice(0, count), OPENAI_LIKE, 1024)!;
      expect(fit.tiles).toHaveLength(count);
      for (const [i, tile] of fit.tiles.entries()) {
        const { x, y, w, h } = tile.content;
        expect(x).toBeGreaterThanOrEqual(1);
        expect(y).toBeGreaterThanOrEqual(1);
        expect(x + w).toBeLessThanOrEqual(fit.renderCanvas.width - 1);
        expect(y + h).toBeLessThanOrEqual(fit.renderCanvas.height - 1);
        for (const other of fit.tiles.slice(i + 1)) expect(overlaps(tile.content, other.content)).toBe(false);
      }
    }
  });

  it('custom R11 tiles keep the aspect of their trim and share one scale', () => {
    const fit = fitSheet(trims.slice(0, 3), OPENAI_LIKE, 1024)!;
    for (const [i, tile] of fit.tiles.entries()) {
      expect(tile.content.w / tile.content.h).toBeCloseTo(trims[i]!.w / trims[i]!.h, 1);
      expect(tile.squarePx).toBe(fit.tiles[0]!.squarePx);
      expect(Math.abs(tile.content.w - tile.squarePx * trims[i]!.w)).toBeLessThan(1);
    }
  });

  it('custom R11 neighbours are separated by at least the gap on each side', () => {
    const fit = fitSheet(trims.slice(0, 2), SQUARE_ONLY, 1024, 1)!;
    const [a, b] = fit.tiles;
    expect(b!.content.x - (a!.content.x + a!.content.w)).toBeGreaterThanOrEqual(2);
  });

  it('custom R11 the crop rect is the content as a fraction of the render canvas', () => {
    const fit = fitSheet(trims.slice(0, 2), OPENAI_LIKE, 1024)!;
    for (const tile of fit.tiles) {
      expect(tile.cropRect.x).toBeCloseTo(tile.content.x / fit.renderCanvas.width, 9);
      expect(tile.cropRect.h).toBeCloseTo(tile.content.h / fit.renderCanvas.height, 9);
    }
  });

  it('custom R9 four to six tiles use rows when that covers more of the canvas', () => {
    const fit = fitSheet(Array.from({ length: 6 }, () => ({ w: 0.4, h: 0.4 })), SQUARE_ONLY, 1024)!;
    expect(fit.arrangement).toBe('rows');
    expect(fit.rowCounts).toEqual([3, 3]);
    expect(new Set(fit.tiles.map((tile) => tile.content.y)).size).toBe(2);
  });

  it('custom R9 the tiles keep the order of the input within the arrangement', () => {
    const fit = fitSheet([THIN_SIDE, TALL, THIN_SIDE], [canvas(1536, 1024)], 1024)!;
    const xs = fit.tiles.map((tile) => tile.content.x);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
  });
});

describe('fitAuxGrid', () => {
  it('custom R10 holds every view in a grid of square tiles with no overlap, for 10 to 20 views', () => {
    for (let count = 10; count <= 20; count += 1) {
      const fit = fitAuxGrid(count, OPENAI_LIKE, 1024)!;
      expect(fit.arrangement).toBe('grid');
      expect(fit.tiles).toHaveLength(count);
      const side = fit.tiles[0]!.content.w;
      for (const [i, tile] of fit.tiles.entries()) {
        expect([tile.content.w, tile.content.h]).toEqual([side, side]);
        expect(tile.squarePx).toBe(side);
        expect(tile.content.x + side).toBeLessThanOrEqual(fit.renderCanvas.width);
        expect(tile.content.y + side).toBeLessThanOrEqual(fit.renderCanvas.height);
        for (const other of fit.tiles.slice(i + 1)) expect(overlaps(tile.content, other.content)).toBe(false);
      }
    }
  });

  it('custom R10 twelve views on a square canvas make a 4 by 3 or 3 by 4 grid with tiles of a quarter side', () => {
    const fit = fitAuxGrid(12, SQUARE_ONLY, 1024)!;
    expect(fit.tiles[0]!.content.w).toBeGreaterThan(240);
    expect(fit.tiles[0]!.content.w).toBeLessThanOrEqual(256);
    expect([fit.rowCounts.length, Math.max(...fit.rowCounts)].sort()).toEqual([3, 4]);
  });

  it('custom R10 picks the canvas with the largest tiles', () => {
    const wide = fitAuxGrid(12, [canvas(1024, 1024), canvas(1536, 1024)], 1024)!;
    expect(wide.canvas).toEqual(canvas(1536, 1024));
    expect(wide.rowCounts).toEqual([4, 4, 4]);
  });

  it('custom R10 views per row fill the grid row by row and the last row may be short', () => {
    const fit = fitAuxGrid(10, SQUARE_ONLY, 1024)!;
    expect(fit.rowCounts.reduce((a, b) => a + b, 0)).toBe(10);
  });

  it('custom R10 no canvas or no view gives no fit', () => {
    expect(fitAuxGrid(12, [], 1024)).toBeNull();
    expect(fitAuxGrid(0, SQUARE_ONLY, 1024)).toBeNull();
  });
});

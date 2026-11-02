import { describe, expect, it } from 'vitest';
import { drawTileBorders } from '../../../../src/projection/engine/capture/drawTileBorders';
import type { PixelRect } from '../../../../src/projection/engine/capture/layout/layoutTypes';

const ATLAS_PX = 32;
const GREY = 0x30;

function greyAtlas(): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(ATLAS_PX * ATLAS_PX * 4);
  for (let index = 0; index < pixels.length; index += 4) pixels.set([GREY, GREY, GREY, 255], index);
  return pixels;
}

const red = (pixels: Uint8ClampedArray, x: number, y: number): number => pixels[(y * ATLAS_PX + x) * 4]!;

describe('drawTileBorders', () => {
  const tile: PixelRect = { x: 8, y: 8, w: 10, h: 12 };

  it('engine R10 the pixels directly outside the tile edges become white', () => {
    const pixels = greyAtlas();
    drawTileBorders(pixels, ATLAS_PX, [tile]);
    expect(red(pixels, 12, 7)).toBe(255); // above
    expect(red(pixels, 12, 20)).toBe(255); // below
    expect(red(pixels, 7, 14)).toBe(255); // left
    expect(red(pixels, 18, 14)).toBe(255); // right
  });

  it('engine R10 the tile content and every pixel further out are unchanged', () => {
    const pixels = greyAtlas();
    drawTileBorders(pixels, ATLAS_PX, [tile]);
    for (let y = 0; y < ATLAS_PX; y += 1) {
      for (let x = 0; x < ATLAS_PX; x += 1) {
        const inside = x >= tile.x && x < tile.x + tile.w && y >= tile.y && y < tile.y + tile.h;
        const outerRing = x >= tile.x - 1 && x <= tile.x + tile.w && y >= tile.y - 1 && y <= tile.y + tile.h;
        if (inside || !outerRing) expect(red(pixels, x, y)).toBe(GREY);
      }
    }
  });

  it('engine R10 the border is rounded: the outer corner pixel is only partly white and the pixels beside it are whiter', () => {
    const pixels = greyAtlas();
    drawTileBorders(pixels, ATLAS_PX, [tile]);
    const corner = red(pixels, 7, 7);
    expect(corner).toBeGreaterThanOrEqual(GREY);
    expect(corner).toBeLessThan(255);
    expect(red(pixels, 7, 10)).toBe(255);
    expect(red(pixels, 10, 7)).toBe(255);
    expect(red(pixels, 7, 9)).toBeGreaterThan(corner);
  });

  it('engine R10 the border pixels are opaque grey-white without a colour cast and keep alpha 255', () => {
    const pixels = greyAtlas();
    drawTileBorders(pixels, ATLAS_PX, [tile]);
    const index = (7 * ATLAS_PX + 12) * 4;
    expect(Array.from(pixels.subarray(index, index + 4))).toEqual([255, 255, 255, 255]);
  });

  it('engine R10 two tiles that touch through their gaps leave a white line two pixels wide between them', () => {
    const pixels = greyAtlas();
    drawTileBorders(pixels, ATLAS_PX, [
      { x: 2, y: 10, w: 8, h: 8 },
      { x: 12, y: 10, w: 8, h: 8 },
    ]);
    expect(red(pixels, 10, 14)).toBe(255);
    expect(red(pixels, 11, 14)).toBe(255);
    expect(red(pixels, 9, 14)).toBe(GREY);
    expect(red(pixels, 12, 14)).toBe(GREY);
  });

  it('engine R10 a tile at the atlas edge is clipped without error and keeps its content', () => {
    const pixels = greyAtlas();
    expect(() => drawTileBorders(pixels, ATLAS_PX, [{ x: 0, y: 0, w: 10, h: 10 }, { x: 22, y: 22, w: 10, h: 10 }])).not.toThrow();
    expect(red(pixels, 0, 0)).toBe(GREY);
    expect(red(pixels, 31, 31)).toBe(GREY);
    expect(red(pixels, 5, 10)).toBe(255);
    expect(red(pixels, 26, 21)).toBe(255);
  });

  it('engine R10 no tiles change nothing', () => {
    const pixels = greyAtlas();
    drawTileBorders(pixels, ATLAS_PX, []);
    expect(pixels).toEqual(greyAtlas());
  });

  it('custom R11 a rectangular canvas is addressed by its own width and clipped at its own height', () => {
    const width = 40;
    const height = 20;
    const pixels = new Uint8ClampedArray(width * height * 4);
    for (let index = 0; index < pixels.length; index += 4) pixels.set([GREY, GREY, GREY, 255], index);
    drawTileBorders(pixels, { width, height }, [{ x: 10, y: 0, w: 10, h: 19 }]);
    const at = (x: number, y: number) => pixels[(y * width + x) * 4]!;
    expect(at(9, 10)).toBe(255); // left of the tile
    expect(at(20, 10)).toBe(255); // right of the tile
    expect(at(15, 19)).toBe(255); // the row below the tile, inside the canvas
    expect(at(15, 18)).toBe(GREY); // inside the tile, untouched
    expect(at(30, 10)).toBe(GREY);
    expect(pixels.length).toBe(width * height * 4);
  });
});

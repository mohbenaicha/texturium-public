import { describe, expect, it } from 'vitest';
import { SNAPSHOT_BACKGROUND } from '../../../../src/projection/engine/capture/captureTypes';
import { readTileBottomUp } from '../../../../src/projection/engine/reproject/readTileBottomUp';

type DrawCall = { args: number[]; fillStyleAtDraw: string };

// A 2D context that records its calls and hands back a canvas whose texel (column, row) holds the value row * 10 + column, top-down.
function fakeContext(sizePx: number) {
  const calls: string[] = [];
  const draws: DrawCall[] = [];
  const fills: { style: string; rect: number[] }[] = [];
  const data = new Uint8ClampedArray(sizePx * sizePx * 4);
  for (let row = 0; row < sizePx; row += 1) {
    for (let column = 0; column < sizePx; column += 1) data.fill(row * 10 + column, (row * sizePx + column) * 4, (row * sizePx + column + 1) * 4);
  }
  const context = {
    fillStyle: '',
    fillRect(...rect: number[]) {
      calls.push('fillRect');
      fills.push({ style: this.fillStyle, rect });
    },
    drawImage(_bitmap: unknown, ...args: number[]) {
      calls.push('drawImage');
      draws.push({ args, fillStyleAtDraw: this.fillStyle });
    },
    getImageData(...rect: number[]) {
      calls.push('getImageData');
      expect(rect).toEqual([0, 0, sizePx, sizePx]);
      return { data };
    },
  };
  return { context: context as unknown as OffscreenCanvasRenderingContext2D, calls, draws, fills };
}

const bitmapOf = (width: number, height: number) => ({ width, height }) as unknown as ImageBitmap;

describe('readTileBottomUp', () => {
  it('engine R49 paints the whole canvas with the snapshot background first, so mip sampling near the tile edge does not mix in black', () => {
    const { context, calls, fills } = fakeContext(4);
    readTileBottomUp(context, bitmapOf(100, 100), { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 4, h: 4 }, 4, new Uint8Array(64), 0);
    expect(calls).toEqual(['fillRect', 'drawImage', 'getImageData']);
    expect(fills).toEqual([{ style: `#${SNAPSHOT_BACKGROUND.toString(16)}`, rect: [0, 0, 4, 4] }]);
  });

  it('engine R49 draws the crop (fractions of the returned image) into the destination rectangle in canvas pixels', () => {
    const { context, draws } = fakeContext(8);
    readTileBottomUp(context, bitmapOf(200, 100), { x: 0.25, y: 0.5, w: 0.5, h: 0.25 }, { x: 2, y: 3, w: 4, h: 2 }, 8, new Uint8Array(256), 0);
    expect(draws).toHaveLength(1);
    expect(draws[0]!.args).toEqual([50, 50, 100, 25, 2, 3, 4, 2]);
  });

  it('engine R49 copies the canvas rows bottom-up, the order of a GL texture', () => {
    const { context } = fakeContext(3);
    const out = new Uint8Array(3 * 3 * 4);
    readTileBottomUp(context, bitmapOf(10, 10), { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 3, h: 3 }, 3, out, 0);
    // Canvas row 0 (values 0, 1, 2) must end up last; canvas row 2 (values 20, 21, 22) first.
    const firstTexelOfRow = (row: number) => out[row * 3 * 4]!;
    expect([firstTexelOfRow(0), firstTexelOfRow(1), firstTexelOfRow(2)]).toEqual([20, 10, 0]);
    expect(Array.from(out.subarray(0, 12)).filter((_, index) => index % 4 === 0)).toEqual([20, 21, 22]);
  });

  it('engine R49 writes at the given offset and leaves the bytes before and after it alone', () => {
    const { context } = fakeContext(2);
    const out = new Uint8Array(40).fill(99);
    readTileBottomUp(context, bitmapOf(10, 10), { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 2, h: 2 }, 2, out, 8);
    expect(Array.from(out.subarray(0, 8))).toEqual(new Array(8).fill(99));
    expect(Array.from(out.subarray(8 + 16))).toEqual(new Array(16).fill(99));
    expect(Array.from(out.subarray(8, 8 + 16)).every((value) => value !== 99)).toBe(true);
  });

  it('engine R49 a single-row tile is copied unchanged', () => {
    const { context } = fakeContext(1);
    const out = new Uint8Array(4);
    readTileBottomUp(context, bitmapOf(4, 4), { x: 0, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1, h: 1 }, 1, out, 0);
    expect(Array.from(out)).toEqual([0, 0, 0, 0]);
  });
});

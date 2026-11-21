import { describe, expect, it } from 'vitest';
import { MASK_BACKGROUND, placeSnappedTile, snapTileToPalette } from '../../../../src/projection/engine/reproject/paletteSnap';

const PALETTE = [{ hex: '#FF0000' }, { hex: '#00FF00' }, { hex: '#0000FF' }];
const RED = [255, 0, 0, 255];
const GREEN = [0, 255, 0, 255];
const BLUE = [0, 0, 255, 255];
const NONE = [0, 0, 0, 0];

const tile = (width: number, height: number, pixels: number[][]) => ({ width, height, rgba: Uint8Array.from(pixels.flat()) });
const pixelAt = (data: Uint8Array, sizePx: number, x: number, yFromTop: number): number[] => {
  const base = ((sizePx - 1 - yFromTop) * sizePx + x) * 4; // rows are stored bottom-up
  return [...data.subarray(base, base + 4)];
};

describe('snapTileToPalette', () => {
  it('mask-mode R10 every pixel becomes exactly a palette colour, whatever the returned shade was', () => {
    const snapped = snapTileToPalette(tile(3, 1, [[240, 20, 30, 255], [10, 230, 40, 255], [20, 30, 250, 200]]), PALETTE);
    expect([...snapped.rgba]).toEqual([...RED, ...GREEN, ...BLUE]);
  });

  it('mask-mode R10 a pixel within 40 levels of the mid grey background is none: alpha 0', () => {
    const snapped = snapTileToPalette(tile(3, 1, [[128, 128, 128, 255], [160, 100, 150, 255], [170, 128, 128, 255]]), PALETTE);
    expect([...snapped.rgba.subarray(0, 4)]).toEqual(NONE);
    expect([...snapped.rgba.subarray(4, 8)]).toEqual(NONE); // 32, 28, 22 away
    expect(snapped.rgba[11]).toBe(255); // 42 away in red: not the background
    expect(MASK_BACKGROUND.tolerance).toBe(40);
  });

  it('mask-mode R10 the tile keeps its own size: no resampling before classifying', () => {
    const snapped = snapTileToPalette(tile(2, 2, [RED, GREEN, BLUE, RED]), PALETTE);
    expect([snapped.width, snapped.height, snapped.rgba.length]).toEqual([2, 2, 16]);
  });
});

describe('placeSnappedTile', () => {
  const snapped = snapTileToPalette(tile(2, 1, [RED, BLUE]), PALETTE);

  it('mask-mode R10 scaling up is nearest-neighbour: no third colour appears at an edge', () => {
    const sizePx = 8;
    const out = new Uint8Array(sizePx * sizePx * 4);
    placeSnappedTile(snapped, { x: 0, y: 0, w: 8, h: 8 }, sizePx, out, 0);
    const seen = new Set<string>();
    for (let y = 0; y < sizePx; y += 1) for (let x = 0; x < sizePx; x += 1) seen.add(pixelAt(out, sizePx, x, y).join(','));
    expect([...seen].sort()).toEqual([RED.join(','), BLUE.join(',')].sort());
    expect(pixelAt(out, sizePx, 3, 5)).toEqual(RED);
    expect(pixelAt(out, sizePx, 4, 5)).toEqual(BLUE);
  });

  it('mask-mode R10 scaling down also yields only palette colours', () => {
    const wide = snapTileToPalette(tile(8, 8, Array.from({ length: 64 }, (_, i) => (i % 8 < 4 ? RED : GREEN))), PALETTE);
    const sizePx = 3;
    const out = new Uint8Array(sizePx * sizePx * 4);
    placeSnappedTile(wide, { x: 0, y: 0, w: 3, h: 3 }, sizePx, out, 0);
    for (let y = 0; y < sizePx; y += 1) for (let x = 0; x < sizePx; x += 1) expect([RED, GREEN]).toContainEqual(pixelAt(out, sizePx, x, y));
  });

  it('mask-mode R10 pixels outside the tile destination stay none and are not seen', () => {
    const sizePx = 8;
    const out = new Uint8Array(sizePx * sizePx * 4);
    placeSnappedTile(snapped, { x: 2, y: 2, w: 4, h: 4 }, sizePx, out, 0);
    expect(pixelAt(out, sizePx, 0, 0)).toEqual(NONE);
    expect(pixelAt(out, sizePx, 7, 7)).toEqual(NONE);
    expect(pixelAt(out, sizePx, 2, 2)).toEqual(RED);
    expect(pixelAt(out, sizePx, 5, 5)).toEqual(BLUE);
  });

  it('mask-mode R10 a none pixel inside the tile is carried over with alpha 0', () => {
    const withNone = snapTileToPalette(tile(2, 1, [RED, [128, 128, 128, 255]]), PALETTE);
    const sizePx = 4;
    const out = new Uint8Array(sizePx * sizePx * 4);
    placeSnappedTile(withNone, { x: 0, y: 0, w: 4, h: 4 }, sizePx, out, 0);
    expect(pixelAt(out, sizePx, 1, 1)).toEqual(RED);
    expect(pixelAt(out, sizePx, 3, 1)).toEqual(NONE);
  });

  it('mask-mode R10 rows are written bottom-up at the layer offset and a fractional destination is honoured', () => {
    const sizePx = 4;
    const out = new Uint8Array(sizePx * sizePx * 4 * 2);
    const column = snapTileToPalette(tile(1, 2, [RED, BLUE]), PALETTE); // red on top, blue below
    placeSnappedTile(column, { x: 0, y: 0, w: 2, h: 4 }, sizePx, out, sizePx * sizePx * 4);
    const second = out.subarray(sizePx * sizePx * 4);
    expect(pixelAt(second, sizePx, 0, 0)).toEqual(RED);
    expect(pixelAt(second, sizePx, 1, 3)).toEqual(BLUE);
    expect(pixelAt(out, sizePx, 0, 0)).toEqual(NONE); // layer 0 untouched
    const fractional = new Uint8Array(sizePx * sizePx * 4);
    placeSnappedTile(snapped, { x: 0.6, y: 0, w: 3, h: 4 }, sizePx, fractional, 0);
    expect(pixelAt(fractional, sizePx, 0, 0)).toEqual(NONE); // the pixel centre 0.5 is left of the destination at 0.6
    expect(pixelAt(fractional, sizePx, 1, 0)).toEqual(RED); // centre 1.5: 30% across the tile
  });
});

import { describe, expect, it } from 'vitest';
import { BrushTileMirror, findInvalidTileRecord } from '../../../../src/projection/engine/session/brushTileMirror';
import type { BrushTileRecord } from '../../../../src/projection/engine/session/sessionTypes';

const NEUTRAL = 0x3c00; // 1.0 as a half float
const PAINTED = 0x3800; // 0.5
const MAP_PX = 100; // tiles 0 and 1 per side; tile 1 is only 36 pixels wide

const tile = (value: number): Uint16Array => new Uint16Array(64 * 64).fill(value);
const record = (layerIndex: number, tx: number, ty: number, value: number): BrushTileRecord => ({ layerIndex, tx, ty, size: 64, halfFloats: tile(value) });
const isNeutral = (r: BrushTileRecord): boolean => r.halfFloats.every((h) => h === NEUTRAL);

describe('BrushTileMirror export', () => {
  it('R38 tiles seeded from the store are not exported again', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.seed([record(0, 0, 0, PAINTED)]);
    expect(mirror.exportChanges()).toEqual([]);
  });

  it('R38 an edited tile is exported once, then not again until it changes', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.set({ layer: 2, tx: 1, ty: 0 }, tile(PAINTED));
    const first = mirror.exportChanges();
    expect(first).toHaveLength(1);
    expect(first[0]).toMatchObject({ layerIndex: 2, tx: 1, ty: 0, size: 64 });
    expect(first[0]!.halfFloats[0]).toBe(PAINTED);
    expect(mirror.exportChanges()).toEqual([]);
    mirror.set({ layer: 2, tx: 1, ty: 0 }, tile(PAINTED)); // same contents again
    expect(mirror.exportChanges()).toEqual([]);
    mirror.set({ layer: 2, tx: 1, ty: 0 }, tile(0x3000));
    expect(mirror.exportChanges()).toHaveLength(1);
  });

  it('R38 a tile that went back to all 1.0 after an export is exported as a neutral tile so the store can delete it', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.set({ layer: 0, tx: 0, ty: 0 }, tile(PAINTED));
    mirror.exportChanges();
    mirror.set({ layer: 0, tx: 0, ty: 0 }, tile(NEUTRAL)); // undo or restore
    const exported = mirror.exportChanges();
    expect(exported).toHaveLength(1);
    expect(isNeutral(exported[0]!)).toBe(true);
    expect(mirror.exportChanges()).toEqual([]);
    expect(mirror.listTiles()).toEqual([]);
  });

  it('R38 a tile that was never exported and is neutral again is not exported at all', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.set({ layer: 0, tx: 0, ty: 0 }, tile(PAINTED));
    mirror.set({ layer: 0, tx: 0, ty: 0 }, tile(NEUTRAL));
    expect(mirror.exportChanges()).toEqual([]);
  });

  it('R38 clearing a layer exports neutral tiles for what the store holds and nothing for the rest', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.set({ layer: 1, tx: 0, ty: 0 }, tile(PAINTED));
    mirror.set({ layer: 3, tx: 0, ty: 1 }, tile(PAINTED));
    mirror.exportChanges();
    mirror.set({ layer: 1, tx: 1, ty: 1 }, tile(PAINTED)); // painted after the export, then cleared
    mirror.clearLayer(1);
    const exported = mirror.exportChanges();
    expect(exported.map((r) => `${r.layerIndex}/${r.tx}/${r.ty}`)).toEqual(['1/0/0']);
    expect(isNeutral(exported[0]!)).toBe(true);
    expect(mirror.listTiles().map((r) => r.layerIndex)).toEqual([3]);
  });

  it('R38 clearing everything exports a neutral tile for every tile the store holds', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.seed([record(0, 0, 0, PAINTED), record(5, 1, 1, PAINTED)]);
    mirror.clearAll();
    const exported = mirror.exportChanges();
    expect(exported).toHaveLength(2);
    expect(exported.every(isNeutral)).toBe(true);
    expect(mirror.listTiles()).toEqual([]);
  });

  it('R38 padding past the map edge is ignored: a tile differing only there is neutral and unchanged', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    const edge = tile(NEUTRAL);
    edge[0 * 64 + 63] = PAINTED; // column 63 of tile 1 is pixel 127, past the 100 pixel map
    mirror.set({ layer: 0, tx: 1, ty: 0 }, edge);
    expect(mirror.exportChanges()).toEqual([]);
    expect(mirror.listTiles()).toEqual([]);
    const inside = tile(NEUTRAL);
    inside[0 * 64 + 35] = PAINTED; // column 35 of tile 1 is pixel 99, the last pixel
    mirror.set({ layer: 0, tx: 1, ty: 0 }, inside);
    expect(mirror.exportChanges()).toHaveLength(1);
  });
});

describe('BrushTileMirror listTiles', () => {
  it('R38 lists every painted tile (seeded or set) for a rebuild, as copies', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.seed([record(0, 0, 0, PAINTED)]);
    mirror.set({ layer: 4, tx: 1, ty: 1 }, tile(0x3000));
    const listed = mirror.listTiles();
    expect(listed.map((r) => `${r.layerIndex}/${r.tx}/${r.ty}`).sort()).toEqual(['0/0/0', '4/1/1']);
    listed[0]!.halfFloats.fill(0);
    expect(mirror.listTiles().every((r) => r.halfFloats.some((h) => h !== 0))).toBe(true);
  });

  it('R38 the mirror keeps its own copy of what it is given', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    const source = tile(PAINTED);
    mirror.set({ layer: 0, tx: 0, ty: 0 }, source);
    source.fill(NEUTRAL);
    expect(mirror.listTiles()).toHaveLength(1);
  });

  it('R38 keysOfLayer lists the painted tiles of one layer', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.set({ layer: 2, tx: 0, ty: 1 }, tile(PAINTED));
    mirror.set({ layer: 3, tx: 0, ty: 0 }, tile(PAINTED));
    expect(mirror.keysOfLayer(2)).toEqual([{ layer: 2, tx: 0, ty: 1 }]);
    expect(mirror.keysOfLayer(0)).toEqual([]);
  });

  it('engine R68 peek and export hand out the stored tile without copying, and a later write leaves it as it was', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    const key = { layer: 0, tx: 0, ty: 0 };
    const taken = tile(PAINTED);
    mirror.adopt(key, taken);
    expect(mirror.peek(key)).toBe(taken);
    expect(mirror.exportChanges()[0]!.halfFloats).toBe(taken);
    mirror.set(key, tile(0x4000));
    expect(taken[0]).toBe(PAINTED);
    expect(mirror.exportChanges()[0]!.halfFloats[0]).toBe(0x4000);
  });

  it('engine R68 a tile written again with the same contents is not exported', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    mirror.seed([record(0, 0, 0, PAINTED)]);
    mirror.set({ layer: 0, tx: 0, ty: 0 }, tile(PAINTED));
    expect(mirror.exportChanges()).toEqual([]);
  });

  it('engine R65 highest is the largest brush value of a tile inside the map; negative values do not count; unbrushed is 1', () => {
    const mirror = new BrushTileMirror(MAP_PX);
    expect(mirror.highest({ layer: 0, tx: 0, ty: 0 })).toBe(1);
    const halves = tile(0xbc00); // -1
    halves[70] = 0x4100; // 2.5
    halves[64 * 63 + 63] = 0x4200; // 3, in the padding of tile (1, 1)
    mirror.set({ layer: 0, tx: 1, ty: 1 }, halves);
    expect(mirror.highest({ layer: 0, tx: 1, ty: 1 })).toBe(2.5);
    mirror.set({ layer: 0, tx: 0, ty: 0 }, tile(PAINTED));
    expect(mirror.highest({ layer: 0, tx: 0, ty: 0 })).toBe(0.5);
  });
});

describe('findInvalidTileRecord', () => {
  it('R38 accepts well-formed records, including edge tiles', () => {
    expect(findInvalidTileRecord([record(0, 0, 0, PAINTED), record(5, 1, 1, PAINTED)], MAP_PX)).toBeUndefined();
  });

  it('R38 rejects a bad layer, a tile outside the map, a wrong size or a wrong length', () => {
    expect(findInvalidTileRecord([record(6, 0, 0, PAINTED)], MAP_PX)).toBeDefined();
    expect(findInvalidTileRecord([record(0, 2, 0, PAINTED)], MAP_PX)).toBeDefined(); // tile 2 starts at pixel 128
    expect(findInvalidTileRecord([record(0, -1, 0, PAINTED)], MAP_PX)).toBeDefined();
    expect(findInvalidTileRecord([{ ...record(0, 0, 0, PAINTED), size: 32 as unknown as 64 }], MAP_PX)).toBeDefined();
    expect(findInvalidTileRecord([{ ...record(0, 0, 0, PAINTED), halfFloats: new Uint16Array(10) }], MAP_PX)).toBeDefined();
    expect(findInvalidTileRecord([record(0.5, 0, 0, PAINTED)], MAP_PX)).toBeDefined();
  });
});

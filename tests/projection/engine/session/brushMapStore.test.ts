import { describe, expect, it } from 'vitest';
import { BrushMapStore } from '../../../../src/projection/engine/session/brushMapStore';
import { BRUSH_TILE_PX, type BrushMaps } from '../../../../src/projection/engine/weights/brushMaps';
import type { TileKey } from '../../../../src/projection/engine/weights/undoStack';

const NEUTRAL = 0x3c00;
const MAP_PX = 128;
const tile = (value: number): Uint16Array => new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX).fill(value);
const nameOf = ({ layer, tx, ty }: TileKey): string => `${layer}/${tx}/${ty}`;

// Brush maps held in memory: a tile that was never written reads as all 1.0.
function fakeMaps(): BrushMaps & { tiles: Map<string, Uint16Array>; scratchReleases: number } {
  const tiles = new Map<string, Uint16Array>();
  const maps = {
    tiles,
    scratchReleases: 0,
    mapSizePx: MAP_PX,
    readTile: (key: TileKey) => (tiles.get(nameOf(key)) ?? tile(NEUTRAL)).slice(),
    writeTile: (key: TileKey, halfFloats: Uint16Array) => void tiles.set(nameOf(key), halfFloats.slice()),
    clearLayer: (layer: number) => {
      for (const name of [...tiles.keys()]) if (name.startsWith(`${layer}/`)) tiles.delete(name);
    },
    clearAll: () => tiles.clear(),
    releaseScratch: () => {
      maps.scratchReleases += 1;
    },
  };
  return maps as unknown as BrushMaps & { tiles: Map<string, Uint16Array>; scratchReleases: number };
}

const key = (layer: number, tx: number, ty: number): TileKey => ({ layer, tx, ty });

describe('BrushMapStore', () => {
  it('engine R29 writeTile writes the maps and the mirror, so an undo step is also in the next export', () => {
    const maps = fakeMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.writeTile(key(1, 0, 0), tile(0x4000));
    expect(maps.readTile(key(1, 0, 0))[0]).toBe(0x4000);
    expect(store.exportChanges()).toMatchObject([{ layerIndex: 1, tx: 0, ty: 0 }]);
    expect(store.readTile(key(1, 0, 0))[0]).toBe(0x4000);
  });

  it('engine R29 a tile whose map write fails is still in the mirror, so a rebuild restores it from the CPU copy', () => {
    const maps = fakeMaps();
    maps.writeTile = () => {
      throw new Error('write failed');
    };
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    expect(() => store.writeTile(key(1, 0, 0), tile(0x4000))).toThrow();
    expect(store.listTiles()).toMatchObject([{ layerIndex: 1, tx: 0, ty: 0 }]);
  });

  it('engine R38 commit copies the painted tiles from the maps to the mirror, and a tile back at 1.0 leaves it', () => {
    const maps = fakeMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    maps.writeTile(key(0, 1, 1), tile(0x3800)); // a stamp wrote the maps directly
    store.commit([key(0, 1, 1)]);
    expect(store.listTiles()).toHaveLength(1);
    maps.writeTile(key(0, 1, 1), tile(NEUTRAL));
    store.commit([key(0, 1, 1)]);
    expect(store.listTiles()).toHaveLength(0);
  });

  it('engine R29 readSettledTile answers from the CPU copy without reading the maps: the committed contents, or 1.0 for a tile never painted', () => {
    const maps = fakeMaps();
    let mapReads = 0;
    const read = maps.readTile;
    maps.readTile = (tileKey) => {
      mapReads += 1;
      return read(tileKey);
    };
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    expect(store.readSettledTile(key(2, 1, 0))).toEqual(tile(NEUTRAL));
    maps.writeTile(key(2, 1, 0), tile(0x3800)); // a stamp wrote the maps directly: the copy does not know yet
    expect(store.readSettledTile(key(2, 1, 0))).toEqual(tile(NEUTRAL));
    store.commit([key(2, 1, 0)]);
    mapReads = 0;
    expect(store.readSettledTile(key(2, 1, 0))).toEqual(tile(0x3800));
    store.writeTile(key(2, 1, 0), tile(0x4000)); // an undo step
    mapReads = 0;
    expect(store.readSettledTile(key(2, 1, 0))).toEqual(tile(0x4000));
    expect(mapReads).toBe(0);
  });

  it('engine R29 a settled tile is a copy: changing it changes neither the CPU copy nor the next answer', () => {
    const store = new BrushMapStore(() => fakeMaps(), MAP_PX, []);
    store.writeTile(key(0, 0, 0), tile(0x4000));
    store.readSettledTile(key(0, 0, 0)).fill(0);
    expect(store.readSettledTile(key(0, 0, 0))).toEqual(tile(0x4000));
  });

  it('engine R38 the stored tiles are the first baseline, so only a change is exported', () => {
    const maps = fakeMaps();
    const record = { layerIndex: 2, tx: 0, ty: 1, size: BRUSH_TILE_PX as 64, halfFloats: tile(0x3800) };
    const store = new BrushMapStore(() => maps, MAP_PX, [record]);
    expect(store.exportChanges()).toEqual([]);
    store.writeTile(key(2, 0, 1), tile(0x3a00));
    expect(store.exportChanges()).toHaveLength(1);
  });

  it('engine R27 clearLayer and clearAll empty the maps and the mirror together, and keysOfLayer lists what is painted', () => {
    const maps = fakeMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.writeTile(key(0, 0, 0), tile(0x3800));
    store.writeTile(key(0, 1, 0), tile(0x3800));
    store.writeTile(key(3, 0, 0), tile(0x3800));
    expect(store.keysOfLayer(0)).toHaveLength(2);
    expect(store.keysOfAllLayers()).toHaveLength(3);
    store.clearLayer(0);
    expect(store.keysOfLayer(0)).toEqual([]);
    expect(maps.tiles.size).toBe(1);
    store.clearAll();
    expect(store.listTiles()).toEqual([]);
    expect(maps.tiles.size).toBe(0);
  });

  it('engine R38 follows the maps a rebuild replaced, because it asks for them each time', () => {
    let maps = fakeMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.writeTile(key(0, 0, 0), tile(0x3800));
    const rebuilt = fakeMaps();
    maps = rebuilt;
    store.writeTile(key(0, 1, 0), tile(0x3800));
    expect(rebuilt.tiles.size).toBe(1);
    store.releaseScratch();
    expect(rebuilt.scratchReleases).toBe(1);
  });
});

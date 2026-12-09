import { describe, expect, it } from 'vitest';
import { BrushMapStore } from '../../../../src/projection/engine/session/brushMapStore';
import { BRUSH_TILE_PX, type BrushMaps } from '../../../../src/projection/engine/weights/brushMaps';
import type { ReleaseEntry, TileKey } from '../../../../src/projection/engine/weights/undoStack';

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
// The undo entry a release fills; only the parts a test looks at are given.
const entryOf = (parts: Partial<ReleaseEntry> = {}): ReleaseEntry => ({ record: () => {}, finish: () => {}, abandon: () => ({ values: { v: [] }, tiles: [] }), ...parts });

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

  // Maps whose rectangle copies hold one value and arrive only when `deliver` is called.
  function releasingMaps() {
    const maps = fakeMaps();
    const waiting: (() => void)[] = [];
    let copy = NEUTRAL;
    maps.readRect = (_layer, rect) => {
      const pixels = new Uint16Array((rect.x1 - rect.x0) * (rect.y1 - rect.y0) * 4).fill(copy);
      return {
        arrived: new Promise<Uint16Array>((resolve) => waiting.push(() => resolve(pixels))),
        now: () => pixels,
      };
    };
    return {
      maps,
      write(layer: number, value: number): void {
        copy = value;
        for (const tx of [0, 1]) for (const ty of [0, 1]) maps.writeTile(key(layer, tx, ty), tile(value));
      },
      deliver: () => waiting.splice(0).forEach((resolve) => resolve()),
    };
  }

  const wholeLayer = (layer: number) => [{ layer, rect: { x0: 0, y0: 0, x1: MAP_PX, y1: MAP_PX } }];

  async function drain(store: BrushMapStore, deliver: () => void): Promise<void> {
    let settled = false;
    void store.settled().then(() => (settled = true));
    while (!settled) {
      deliver();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  it('engine R67 a release writes the maps, then brings the tiles into the CPU copy and the entry', async () => {
    const { maps, write, deliver } = releasingMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    const recorded: string[] = [];
    let finished = false;
    store.release(wholeLayer(2), () => write(2, 0x4000), () => entryOf({
      record: (tileKey) => recorded.push(nameOf(tileKey)),
      finish: () => (finished = true),
    }));
    expect(store.busy).toBe(true);
    expect(finished).toBe(false);
    expect(store.keysOfLayer(2)).toHaveLength(4); // on the way
    expect(store.highestStored(key(2, 0, 0))).toBe(Infinity); // not known yet
    await drain(store, deliver);
    expect(finished).toBe(true);
    expect(recorded).toHaveLength(4);
    expect(store.highestStored(key(2, 0, 0))).toBe(2);
    expect(store.listTiles()).toHaveLength(4);
    expect(store.exportChanges()).toHaveLength(4);
  });

  it('engine R67 a stroke asking for a released tile gets the released contents, and each key once', async () => {
    const { maps, write, deliver } = releasingMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.writeTile(key(1, 0, 0), tile(0x3800));
    store.release(wholeLayer(1), () => write(1, 0x4000), () => entryOf());
    expect(store.keysOfLayer(1)).toHaveLength(4);
    expect(store.readSettledTile(key(1, 0, 0))[0]).toBe(0x4000);
    await drain(store, deliver);
    expect(store.keysOfLayer(1)).toHaveLength(4);
  });

  it('engine R66 cancel drops a release and settles', async () => {
    const { maps, write } = releasingMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.release(wholeLayer(0), () => write(0, 0x4000), () => entryOf());
    store.cancel();
    await store.settled();
    expect(store.busy).toBe(false);
    expect(store.listTiles()).toEqual([]);
  });

  it('engine R70 a cancelled release is undone: the CPU copy and the layer values go back to before it', () => {
    const { maps, write } = releasingMaps();
    const lost: number[][] = [];
    const store = new BrushMapStore(() => maps, MAP_PX, [], (values) => lost.push(values.v));
    store.writeTile(key(0, 0, 0), tile(0x3800));
    const entry = entryOf({ abandon: () => ({ values: { v: [0.3] }, tiles: [{ key: key(0, 0, 0), halfFloats: tile(0x3800) }] }) });
    store.release(wholeLayer(0), () => write(0, 0x4000), () => entry);
    store.readSettledTile(key(0, 0, 0)); // one tile was already across
    store.cancel();
    expect(store.listTiles()).toMatchObject([{ layerIndex: 0, tx: 0, ty: 0 }]);
    expect(store.listTiles()[0]!.halfFloats[0]).toBe(0x3800);
    expect(lost).toEqual([[0.3]]);
  });

  it('engine R70 settleNow brings a release across before returning', () => {
    const { maps, write } = releasingMaps();
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.release(wholeLayer(2), () => write(2, 0x4000), () => entryOf());
    store.settleNow();
    expect(store.busy).toBe(false);
    expect(store.exportChanges()).toHaveLength(4);
  });

  it('engine R68 writeTiles writes one rectangle per layer around the tiles and keeps the tiles between them', () => {
    const maps = fakeMaps();
    const rects: { layer: number; rect: unknown }[] = [];
    maps.writeRect = (layer, rect, halfFloats) => {
      rects.push({ layer, rect });
      const width = rect.x1 - rect.x0;
      for (let y = rect.y0; y < rect.y1; y += BRUSH_TILE_PX) {
        for (let x = rect.x0; x < rect.x1; x += BRUSH_TILE_PX) {
          maps.writeTile(key(layer, x / BRUSH_TILE_PX, y / BRUSH_TILE_PX), tile(halfFloats[(y - rect.y0) * width + (x - rect.x0)]!));
        }
      }
    };
    const store = new BrushMapStore(() => maps, MAP_PX, []);
    store.writeTile(key(0, 1, 0), tile(0x3800));
    store.writeTiles([
      { key: key(0, 0, 0), halfFloats: tile(0x4000) },
      { key: key(0, 1, 1), halfFloats: tile(0x4000) },
      { key: key(3, 1, 0), halfFloats: tile(0x4000) },
    ]);
    expect(rects).toEqual([
      { layer: 0, rect: { x0: 0, y0: 0, x1: 128, y1: 128 } },
      { layer: 3, rect: { x0: 64, y0: 0, x1: 128, y1: 64 } },
    ]);
    expect([key(0, 0, 0), key(0, 1, 0), key(0, 0, 1), key(0, 1, 1), key(3, 1, 0)].map((k) => maps.readTile(k)[0])).toEqual([0x4000, 0x3800, NEUTRAL, 0x4000, 0x4000]);
    expect(store.listTiles()).toHaveLength(4);
    expect(store.exportChanges()).toHaveLength(4);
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

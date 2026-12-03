import { describe, expect, it } from 'vitest';
import { createDefaultLayerValues, type LayerValues } from '../../../../src/projection/engine/weights/layerValues';
import { MAX_UNDO_BYTES, MAX_UNDO_ENTRIES, UndoStack,type TileKey, type TileStorage } from '../../../../src/projection/engine/weights/undoStack';

// An in-memory brush: every tile starts at one half-float value.
class FakeTiles implements TileStorage {
  private readonly tiles = new Map<string, Uint16Array>();
  failReads = false;
  failWritesFor: TileKey | undefined;
  readTile(key: TileKey): Uint16Array {
    if (this.failReads) throw new Error('read failed');
    const name = `${key.layer}/${key.tx}/${key.ty}`;
    if (!this.tiles.has(name)) this.tiles.set(name, new Uint16Array(64 * 64).fill(0x3c00));
    return this.tiles.get(name)!.slice();
  }
  writeTile(key: TileKey, halfFloats: Uint16Array): void {
    if (this.failWritesFor && this.failWritesFor.layer === key.layer && this.failWritesFor.tx === key.tx && this.failWritesFor.ty === key.ty) throw new Error('write failed');
    this.tiles.set(`${key.layer}/${key.tx}/${key.ty}`, halfFloats.slice());
  }
  fill(key: TileKey, value: number): void {
    this.writeTile(key, new Uint16Array(64 * 64).fill(value));
  }
}

const super_readTile = (storage: SettledTiles, key: TileKey): Uint16Array => FakeTiles.prototype.readTile.call(storage, key);

const A: TileKey = { layer: 0, tx: 0, ty: 0 };
const B: TileKey = { layer: 3, tx: 1, ty: 2 };
const valuesOf = (v: number): LayerValues => ({ v: Array.from({ length: 6 }, () => v) });

// One stroke: capture the tiles, change them, end the stroke.
function paint(stack: UndoStack, storage: FakeTiles, keys: TileKey[], value: number, before = createDefaultLayerValues(), after = before): boolean {
  stack.beginStroke(before);
  stack.captureBefore(keys);
  for (const key of keys) storage.fill(key, value);
  return stack.endStroke(after);
}

// Like the real store: tile contents as of the last commit are known without asking the GPU, which stalls for every tile it is asked about.
class SettledTiles extends FakeTiles {
  gpuReads = 0;
  private readonly settled = new Map<string, Uint16Array>();
  override readTile(key: TileKey): Uint16Array {
    this.gpuReads += 1;
    return super.readTile(key);
  }
  readSettledTile(key: TileKey): Uint16Array {
    return (this.settled.get(`${key.layer}/${key.tx}/${key.ty}`) ?? new Uint16Array(64 * 64).fill(0x3c00)).slice();
  }
  commit(key: TileKey): void {
    this.settled.set(`${key.layer}/${key.tx}/${key.ty}`, super.readTile(key));
  }
  // A stamp writes the maps directly: the settled copy learns of it at the commit.
  stamp(key: TileKey, value: number): void {
    super.fill(key, value);
  }
  override writeTile(key: TileKey, halfFloats: Uint16Array): void {
    super.writeTile(key, halfFloats);
    this.settled.set(`${key.layer}/${key.tx}/${key.ty}`, halfFloats.slice());
  }
  override fill(key: TileKey, value: number): void {
    this.writeTile(key, new Uint16Array(64 * 64).fill(value));
  }
}

describe('UndoStack', () => {
  it('engine R68 undo and redo hand all their tiles at once to a storage that can write them together', () => {
    const batches: { key: TileKey; value: number }[][] = [];
    class Batching extends FakeTiles {
      writeTiles(tiles: { key: TileKey; halfFloats: Uint16Array }[]): void {
        batches.push(tiles.map((t) => ({ key: t.key, value: t.halfFloats[0]! })));
      }
    }
    const storage = new Batching();
    const stack = new UndoStack(storage);
    paint(stack, storage, [A, B], 0x4000);
    stack.undo();
    stack.redo();
    expect(batches).toEqual([
      [{ key: A, value: 0x3c00 }, { key: B, value: 0x3c00 }],
      [{ key: A, value: 0x4000 }, { key: B, value: 0x4000 }],
    ]);
  });

  it('R29 a stroke reads the before and after of its tiles from the settled copy, never from the GPU, and undo still puts the exact bytes back', () => {
    const storage = new SettledTiles();
    const stack = new UndoStack(storage);
    const original = storage.readSettledTile(A);
    storage.gpuReads = 0;
    stack.beginStroke(createDefaultLayerValues());
    stack.captureBefore([A]);
    storage.stamp(A, 0x4000);
    stack.captureBefore([A]);
    storage.commit(A);
    expect(stack.endStroke(createDefaultLayerValues())).toBe(true);
    expect(storage.gpuReads).toBe(0);
    stack.undo();
    expect(storage.readSettledTile(A)).toEqual(original);
    expect(super_readTile(storage, A)).toEqual(original);
    stack.redo();
    expect(super_readTile(storage, A)).toEqual(new Uint16Array(64 * 64).fill(0x4000));
  });

  it('R29 undo puts back the exact bytes of the tiles a stroke changed, redo puts back the result', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const original = [storage.readTile(A), storage.readTile(B)];
    expect(paint(stack, storage, [A, B], 0x4000)).toBe(true);
    const painted = [storage.readTile(A), storage.readTile(B)];
    expect(painted[0]).not.toEqual(original[0]);

    expect(stack.undo()).toBeDefined();
    expect([storage.readTile(A), storage.readTile(B)]).toEqual(original);
    expect(stack.redo()).toBeDefined();
    expect([storage.readTile(A), storage.readTile(B)]).toEqual(painted);
  });

  it('R29 a tile touched twice in one stroke is restored to its state before the first touch', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const original = storage.readTile(A);
    stack.beginStroke(createDefaultLayerValues());
    stack.captureBefore([A]);
    storage.fill(A, 0x4000);
    stack.captureBefore([A]); // a second stamp on the same tile
    storage.fill(A, 0x4200);
    stack.endStroke(createDefaultLayerValues());
    stack.undo();
    expect(storage.readTile(A)).toEqual(original);
    stack.redo();
    expect(storage.readTile(A)).toEqual(new Uint16Array(64 * 64).fill(0x4200));
  });

  it('R29 tiles a stroke touched but left unchanged are not kept, and a stroke that changed nothing is not an entry', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    stack.beginStroke(createDefaultLayerValues());
    stack.captureBefore([A, B]);
    storage.fill(B, 0x4000);
    expect(stack.endStroke(createDefaultLayerValues())).toBe(true);
    expect(stack.lastEntryTileCount).toBe(1);

    stack.beginStroke(createDefaultLayerValues());
    stack.captureBefore([A]);
    expect(stack.endStroke(createDefaultLayerValues())).toBe(false);
    expect(stack.undoCount).toBe(1);
  });

  it('R29 a layer drag is an entry too: undo gives back the values before it, redo the values after it', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    stack.beginStroke(valuesOf(0.5));
    expect(stack.endStroke(valuesOf(0.7))).toBe(true);
    expect(stack.undo()).toEqual(valuesOf(0.5));
    expect(stack.redo()).toEqual(valuesOf(0.7));
  });

  it('R29 a stroke that mixes painting and a layer drag is one entry', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const original = storage.readTile(A);
    paint(stack, storage, [A], 0x4000, valuesOf(0.5), valuesOf(0.2));
    expect(stack.undoCount).toBe(1);
    expect(stack.undo()).toEqual(valuesOf(0.5));
    expect(storage.readTile(A)).toEqual(original);
  });

  it('R29 undo and redo with nothing to do change nothing', () => {
    const stack = new UndoStack(new FakeTiles());
    expect(stack.canUndo).toBe(false);
    expect(stack.canRedo).toBe(false);
    expect(stack.undo()).toBeUndefined();
    expect(stack.redo()).toBeUndefined();
  });

  it('R29 a new entry clears the redo list', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    paint(stack, storage, [A], 0x4000);
    stack.undo();
    expect(stack.canRedo).toBe(true);
    paint(stack, storage, [B], 0x4000);
    expect(stack.canRedo).toBe(false);
    expect(stack.redo()).toBeUndefined();
  });

  it('R29 the stack keeps the last 50 entries and drops the oldest', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    expect(MAX_UNDO_ENTRIES).toBe(50);
    // Entry n paints tile (n, 0) of layer 0 so each entry's effect can be told apart.
    const keyOf = (n: number): TileKey => ({ layer: 0, tx: n, ty: 0 });
    for (let n = 0; n < 51; n += 1) paint(stack, storage, [keyOf(n)], 0x4000);
    expect(stack.undoCount).toBe(50);
    let undone = 0;
    while (stack.undo()) undone += 1;
    expect(undone).toBe(50);
    expect(storage.readTile(keyOf(0))[0]).toBe(0x4000); // entry 0 was dropped, so it cannot be undone
    expect(storage.readTile(keyOf(1))[0]).toBe(0x3c00); // entry 1 was the oldest kept
    expect(storage.readTile(keyOf(50))[0]).toBe(0x3c00);
  });

  it('engine R67 the history holds at most the byte bound: the oldest entries go first, the newest always stays', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage, 50, 3 * 16384); // three one-tile entries (before and after: 16 KiB a tile)
    const keyOf = (n: number): TileKey => ({ layer: 0, tx: n, ty: 0 });
    for (let n = 0; n < 4; n += 1) paint(stack, storage, [keyOf(n)], 0x4000);
    expect(stack.undoCount).toBe(3);
    paint(stack, storage, [keyOf(10), keyOf(11), keyOf(12), keyOf(13), keyOf(14)], 0x4000); // alone above the bound
    expect(stack.undoCount).toBe(1);
    expect(stack.undo()).toBeDefined();
    expect(storage.readTile(keyOf(14))[0]).toBe(0x3c00);
  });

  // Brush maps are 410, 819 and 1638 px (atlas 1K, 2K, 4K): 7, 13 and 26 tiles a side.
  it('engine R67 steps rewriting all six maps keep 50, 32 and 8 at atlas 1K, 2K and 4K; one whole map at 4K keeps 48', () => {
    expect(MAX_UNDO_BYTES).toBe(512 * 1024 * 1024);
    const tile = new Uint16Array(64 * 64);
    const keptSteps = (tilesPerStep: number): number => {
      const stack = new UndoStack(new FakeTiles());
      for (let step = 0; step < 60; step += 1) {
        const entry = stack.pushRelease(valuesOf(0.5), valuesOf(0.7));
        for (let i = 0; i < tilesPerStep; i += 1) entry.record(A, tile, tile);
        entry.finish();
      }
      return stack.undoCount;
    };
    expect([keptSteps(6 * 7 * 7), keptSteps(6 * 13 * 13), keptSteps(6 * 26 * 26), keptSteps(26 * 26)]).toEqual([50, 32, 8, 48]);
  });

  it('engine R68 releaseStroke ends the open stroke as an entry that takes its tiles later', () => {
    const stack = new UndoStack(new FakeTiles());
    stack.beginStroke(valuesOf(0.5));
    const entry = stack.releaseStroke(valuesOf(0.5));
    expect(stack.endStroke(valuesOf(0.5))).toBe(false); // the stroke is over
    entry.record(A, new Uint16Array(64 * 64), new Uint16Array(64 * 64).fill(0x4000));
    entry.finish();
    expect(stack.undoCount).toBe(1);
    expect(stack.lastEntryTileCount).toBe(1);
  });

  it('engine R70 abandoning a release drops it and what came after, and names the tiles and values from before it', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    paint(stack, storage, [A], 0x3800); // an earlier stroke stays
    const lost = stack.pushRelease(valuesOf(0.5), valuesOf(0.7));
    lost.record(A, new Uint16Array(64 * 64).fill(0x3800), new Uint16Array(64 * 64).fill(0x4000));
    const later = stack.pushRelease(valuesOf(0.7), valuesOf(0.9));
    later.record(A, new Uint16Array(64 * 64).fill(0x4000), new Uint16Array(64 * 64).fill(0x3a00));
    const undone = lost.abandon();
    expect(undone.values).toEqual(valuesOf(0.5));
    expect(undone.tiles.map((t) => t.halfFloats[0])).toEqual([0x4000, 0x3800]); // written in this order, the oldest wins
    expect(stack.undoCount).toBe(1);
    expect(stack.canRedo).toBe(false);
    later.finish(); // gone already: nothing happens
    expect(stack.undoCount).toBe(1);
  });

  it('engine R67 a release is one entry at once; its tiles arrive later and undo and redo put them back', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const entry = stack.pushRelease(valuesOf(0.5), valuesOf(0.7));
    expect(stack.undoCount).toBe(1);
    const before = storage.readTile(A);
    const after = new Uint16Array(64 * 64).fill(0x4000);
    storage.writeTile(A, after);
    entry.record(A, before, after);
    entry.finish();
    expect(stack.lastEntryTileCount).toBe(1);
    expect(stack.undo()).toEqual(valuesOf(0.5));
    expect(storage.readTile(A)).toEqual(before);
    expect(stack.redo()).toEqual(valuesOf(0.7));
    expect(storage.readTile(A)).toEqual(after);
  });

  it('engine R67 a release that changed no tile and no value leaves no entry and keeps the redo list', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    paint(stack, storage, [A], 0x4000);
    stack.undo();
    const entry = stack.pushRelease(valuesOf(0.5), valuesOf(0.5));
    entry.finish();
    expect(stack.undoCount).toBe(0);
    expect(stack.canRedo).toBe(true);
  });

  it('engine R67 a release that only moved brush tiles is an entry and clears the redo list', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    paint(stack, storage, [A], 0x4000);
    stack.undo();
    const entry = stack.pushRelease(valuesOf(0.5), valuesOf(0.5));
    entry.record(B, new Uint16Array(64 * 64).fill(0x3c00), new Uint16Array(64 * 64).fill(0x4400));
    entry.finish();
    expect(stack.undoCount).toBe(1);
    expect(stack.canRedo).toBe(false);
  });

  it('engine R67 a release whose tiles pass the byte bound drops the older entries when they have arrived', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage, 50, 2 * 16384);
    paint(stack, storage, [A], 0x4000);
    const entry = stack.pushRelease(valuesOf(0.5), valuesOf(0.7));
    const tile = new Uint16Array(64 * 64).fill(0x4400);
    entry.record(A, tile, tile);
    entry.record(B, tile, tile);
    entry.finish();
    expect(stack.undoCount).toBe(1);
    expect(stack.undo()).toEqual(valuesOf(0.5));
  });

  it('R29 calls outside a stroke are ignored and a started stroke can be dropped', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    stack.captureBefore([A]);
    expect(stack.endStroke(createDefaultLayerValues())).toBe(false);
    stack.beginStroke(createDefaultLayerValues());
    stack.captureBefore([A]);
    storage.fill(A, 0x4000);
    stack.cancelStroke();
    expect(stack.endStroke(createDefaultLayerValues())).toBe(false);
    expect(stack.undoCount).toBe(0);
  });

  it('R29 a rolled-back stroke puts every captured tile back, returns the values from before it and makes no entry', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const before = valuesOf(0.5);
    stack.beginStroke(before);
    stack.captureBefore([A, B]);
    storage.fill(A, 0x4000);
    storage.fill(B, 0x4400);
    const neutral = new Uint16Array(64 * 64).fill(0x3c00);
    expect(stack.rollbackStroke()).toEqual({ values: before, restored: true });
    expect(storage.readTile(A)).toEqual(neutral);
    expect(storage.readTile(B)).toEqual(neutral);
    expect(stack.undoCount).toBe(0);
    expect(stack.endStroke(before)).toBe(false);
  });

  it('R29 an endStroke that fails while reading the tiles keeps the stroke open so it can still be rolled back', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    stack.beginStroke(valuesOf(0.5));
    stack.captureBefore([A]);
    storage.fill(A, 0x4000);
    storage.failReads = true;
    expect(() => stack.endStroke(valuesOf(0.5))).toThrow();
    storage.failReads = false;
    expect(stack.undoCount).toBe(0);
    expect(stack.rollbackStroke()?.restored).toBe(true);
    expect(storage.readTile(A)).toEqual(new Uint16Array(64 * 64).fill(0x3c00));
  });

  it('R29 when one tile cannot be written back the others still are, and the result says the restore was incomplete', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const before = valuesOf(0.5);
    stack.beginStroke(before);
    stack.captureBefore([A, B]);
    storage.fill(A, 0x4000);
    storage.fill(B, 0x4400);
    storage.failWritesFor = A;
    const rolled = stack.rollbackStroke();
    expect(rolled).toEqual({ values: before, restored: false });
    expect(storage.readTile(B)).toEqual(new Uint16Array(64 * 64).fill(0x3c00));
    expect(stack.undoCount).toBe(0);
  });

  it('R29 rolling back with no open stroke changes nothing and returns undefined', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    paint(stack, storage, [A], 0x4000);
    expect(stack.rollbackStroke()).toBeUndefined();
    expect(storage.readTile(A)[0]).toBe(0x4000);
    expect(stack.undoCount).toBe(1);
  });

  it('R29 a rollback leaves earlier entries and the redo list alone', () => {
    const storage = new FakeTiles();
    const stack = new UndoStack(storage);
    const C: TileKey = { layer: 5, tx: 3, ty: 3 };
    paint(stack, storage, [C], 0x4800);
    paint(stack, storage, [A], 0x4000);
    stack.undo();
    stack.beginStroke(createDefaultLayerValues());
    stack.captureBefore([B]);
    storage.fill(B, 0x4400);
    stack.rollbackStroke();
    expect(stack.undoCount).toBe(1);
    expect(stack.canRedo).toBe(true);
    expect(stack.redo()).toBeDefined();
    expect(storage.readTile(A)).toEqual(new Uint16Array(64 * 64).fill(0x4000));
    expect(storage.readTile(C)).toEqual(new Uint16Array(64 * 64).fill(0x4800));
    expect(storage.readTile(B)).toEqual(new Uint16Array(64 * 64).fill(0x3c00));
  });
});

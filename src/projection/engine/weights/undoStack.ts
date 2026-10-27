import type { LayerValues } from './layerValues';

export const MAX_UNDO_ENTRIES = 50;

// One 64x64 tile of one layer's brush map (data-model: BrushTileRecord).
export interface TileKey {
  layer: number;
  tx: number;
  ty: number;
}

// Where tile contents live: the brush maps, or any stand-in with the same two calls.
export interface TileStorage {
  readTile(key: TileKey): Uint16Array;
  writeTile(key: TileKey, halfFloats: Uint16Array): void;
  // The tile as of the last write or commit, when the storage keeps a copy that is cheaper than readTile (the GPU stalls on every
  // read): the stroke asks here for the contents before its first touch and, once the caller committed, after its last.
  readSettledTile?(key: TileKey): Uint16Array;
}

interface TileChange {
  key: TileKey;
  before: Uint16Array;
  after: Uint16Array;
}

interface UndoEntry {
  tiles: TileChange[];
  valuesBefore: LayerValues;
  valuesAfter: LayerValues;
}

interface OpenStroke {
  valuesBefore: LayerValues;
  before: Map<string, { key: TileKey; before: Uint16Array }>;
}

const nameOf = ({ layer, tx, ty }: TileKey): string => `${layer}/${tx}/${ty}`;
const copyValues = (values: LayerValues): LayerValues => ({ v: [...values.v] });
const sameValues = (a: LayerValues, b: LayerValues): boolean => a.v.length === b.v.length && a.v.every((value, i) => value === b.v[i]);
const sameTile = (a: Uint16Array, b: Uint16Array): boolean => a.length === b.length && a.every((half, i) => half === b[i]);

// R29: undo and redo for brush strokes and layer drags. An entry keeps only the 64x64 tiles the stroke changed (before and
// after) and the layer values around it, never a whole brush map. The last 50 entries are kept.
export class UndoStack {
  private undoEntries: UndoEntry[] = [];
  private redoEntries: UndoEntry[] = [];
  private open: OpenStroke | undefined;
  private lastTileCount = 0;

  constructor(
    private readonly storage: TileStorage,
    private readonly limit = MAX_UNDO_ENTRIES,
  ) {}

  get canUndo(): boolean {
    return this.undoEntries.length > 0;
  }

  get canRedo(): boolean {
    return this.redoEntries.length > 0;
  }

  get undoCount(): number {
    return this.undoEntries.length;
  }

  // Tiles held by the entry the last endStroke added.
  get lastEntryTileCount(): number {
    return this.lastTileCount;
  }

  // Starts collecting a stroke; a stroke that was never ended is dropped.
  beginStroke(layerValues: LayerValues): void {
    this.open = { valuesBefore: copyValues(layerValues), before: new Map() };
  }

  // Call with the tiles an edit is about to change. The first call for a tile keeps its contents; later calls change nothing.
  captureBefore(keys: TileKey[]): void {
    if (!this.open) return;
    for (const key of keys) {
      const name = nameOf(key);
      if (!this.open.before.has(name)) this.open.before.set(name, { key: { ...key }, before: this.readSettled(key) });
    }
  }

  // Closes the stroke. Returns true when it changed a tile or the layer values and so became an undo entry.
  endStroke(layerValues: LayerValues): boolean {
    const stroke = this.open;
    if (!stroke) return false;
    const tiles: TileChange[] = [];
    for (const { key, before } of stroke.before.values()) {
      const after = this.readSettled(key); // a failed read leaves the stroke open so it can be rolled back
      if (!sameTile(before, after)) tiles.push({ key, before, after });
    }
    this.open = undefined;
    const valuesAfter = copyValues(layerValues);
    if (tiles.length === 0 && sameValues(stroke.valuesBefore, valuesAfter)) return false;
    this.undoEntries.push({ tiles, valuesBefore: stroke.valuesBefore, valuesAfter });
    if (this.undoEntries.length > this.limit) this.undoEntries.shift();
    this.redoEntries = [];
    this.lastTileCount = tiles.length;
    return true;
  }

  // Forgets the open stroke without making an entry. Tiles already changed stay as they are.
  cancelStroke(): void {
    this.open = undefined;
  }

  // Abandons the open stroke: tries to put every captured tile back (one that cannot be written does not stop the rest;
  // `restored` is then false) and returns the layer values from before it, or undefined with no open stroke. Makes no entry
  // and leaves the undo and redo lists as they were.
  rollbackStroke(): { values: LayerValues; restored: boolean } | undefined {
    const stroke = this.open;
    this.open = undefined;
    if (!stroke) return undefined;
    let restored = true;
    for (const { key, before } of stroke.before.values()) {
      try {
        this.storage.writeTile(key, before);
      } catch {
        restored = false;
      }
    }
    return { values: stroke.valuesBefore, restored };
  }

  // Puts back the tiles of the latest entry and returns the layer values from before it, or undefined with nothing to undo.
  undo(): LayerValues | undefined {
    const entry = this.undoEntries.pop();
    if (!entry) return undefined;
    for (const { key, before } of entry.tiles) this.storage.writeTile(key, before);
    this.redoEntries.push(entry);
    return copyValues(entry.valuesBefore);
  }

  // Re-applies the latest undone entry and returns the layer values from after it, or undefined with nothing to redo.
  redo(): LayerValues | undefined {
    const entry = this.redoEntries.pop();
    if (!entry) return undefined;
    for (const { key, after } of entry.tiles) this.storage.writeTile(key, after);
    this.undoEntries.push(entry);
    return copyValues(entry.valuesAfter);
  }

  private readSettled(key: TileKey): Uint16Array {
    return this.storage.readSettledTile ? this.storage.readSettledTile(key) : this.storage.readTile(key);
  }
}

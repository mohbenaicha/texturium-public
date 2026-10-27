import type { BrushMaps } from '../weights/brushMaps';
import { LAYER_COUNT } from '../weights/layerValues';
import type { TileKey, TileStorage } from '../weights/undoStack';
import { BrushTileMirror } from './brushTileMirror';
import type { BrushTileRecord } from './sessionTypes';

// The part of the brush maps the store uses; a test passes a plain object.
type MapOperations = Pick<BrushMaps, 'readTile' | 'writeTile' | 'clearLayer' | 'clearAll' | 'releaseScratch'>;

// The contents of the brush maps outside a stroke, and their CPU copy, kept in step: every write, clear and end of stroke goes
// through here, so the mirror that export and rebuild rely on (R38) equals the maps outside an open stroke (stamps write the maps
// directly; `commit` catches the mirror up; a rolled-back stroke writes its tiles back through here; a dropped stroke's tiles are
// not synced, see the architecture's open items). It is
// the TileStorage of the undo stack. It does not own the maps' lifetime (ResidentGpuSet does) and asks for them on every use,
// because a rebuild after context loss replaces them.
export class BrushMapStore implements TileStorage {
  private readonly mirror: BrushTileMirror;

  constructor(private readonly maps: () => MapOperations, mapSizePx: number, stored: BrushTileRecord[]) {
    this.mirror = new BrushTileMirror(mapSizePx);
    this.mirror.seed(stored);
  }

  readTile(key: TileKey): Uint16Array {
    return this.maps().readTile(key);
  }

  // The tile as of the last write or commit, from the CPU copy: reading the maps stalls the GPU for every tile, so a stroke asks here.
  readSettledTile(key: TileKey): Uint16Array {
    return this.mirror.read(key);
  }

  writeTile(key: TileKey, halfFloats: Uint16Array): void {
    this.mirror.set(key, halfFloats); // first: if the maps cannot be written, a rebuild still restores this tile from the mirror
    this.maps().writeTile(key, halfFloats);
  }

  // R27 level 1: one layer's brush deleted.
  clearLayer(layer: number): void {
    this.maps().clearLayer(layer);
    this.mirror.clearLayer(layer);
  }

  // R27 level 2: every brush deleted.
  clearAll(): void {
    this.maps().clearAll();
    this.mirror.clearAll();
  }

  keysOfLayer(layer: number): TileKey[] {
    return this.mirror.keysOfLayer(layer);
  }

  keysOfAllLayers(): TileKey[] {
    return Array.from({ length: LAYER_COUNT }, (_, layer) => this.mirror.keysOfLayer(layer)).flat();
  }

  // The end of a stroke: the tiles the stamps changed are read back from the maps into the mirror.
  commit(keys: Iterable<TileKey>): void {
    for (const key of keys) this.mirror.set(key, this.maps().readTile(key));
  }

  // The stamps' scratch buffer, released at the end or drop of a stroke.
  releaseScratch(): void {
    this.maps().releaseScratch();
  }

  // R38: every painted tile, for writing into new maps after a rebuild.
  listTiles(): BrushTileRecord[] {
    return this.mirror.listTiles();
  }

  // R38: the tiles that differ from the last export; they become the new baseline.
  exportChanges(): BrushTileRecord[] {
    return this.mirror.exportChanges();
  }
}

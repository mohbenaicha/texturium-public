import { BRUSH_TILE_PX, type BrushMaps } from '../weights/brushMaps';
import { LAYER_COUNT } from '../weights/layerValues';
import type { LayerRect } from '../weights/releaseDrag';
import type { LayerValues } from '../weights/layerValues';
import type { ReleaseEntry, TileContents, TileKey, TileStorage } from '../weights/undoStack';
import { BrushReadback } from './brushReadback';
import { BrushTileMirror } from './brushTileMirror';
import type { BrushTileRecord } from './sessionTypes';

// The part of the brush maps the store uses; a test passes a plain object.
type MapOperations = Pick<BrushMaps, 'mapSizePx' | 'readTile' | 'readRect' | 'writeTile' | 'writeRect' | 'clearLayer' | 'clearAll' | 'releaseScratch'>;

// The contents of the brush maps outside a stroke, and their CPU copy, kept in step: every write, clear and end of stroke goes
// through here, so the mirror that export and rebuild rely on (R38) equals the maps outside an open stroke (stamps write the maps
// directly; `commit` catches the mirror up; a rolled-back stroke writes its tiles back through here; a dropped stroke's tiles are
// not synced, see the architecture's open items). It is
// the TileStorage of the undo stack. It does not own the maps' lifetime (ResidentGpuSet does) and asks for them on every use,
// because a rebuild after context loss replaces them.
export class BrushMapStore implements TileStorage {
  private readonly mirror: BrushTileMirror;
  private readonly readback: BrushReadback;

  // `undone` gets the layer values from before a release that was dropped (R70); `failed` then gets why, when it was a failed read.
  constructor(
    private readonly maps: () => MapOperations,
    mapSizePx: number,
    stored: BrushTileRecord[],
    private readonly undone: (valuesBefore: LayerValues) => void = () => {},
    failed: (error: unknown) => void = () => {},
  ) {
    this.mirror = new BrushTileMirror(mapSizePx);
    this.mirror.seed(stored);
    this.readback = new BrushReadback(maps, this.mirror, failed);
  }

  readTile(key: TileKey): Uint16Array {
    return this.maps().readTile(key);
  }

  // The tile as of the last write or commit, from the CPU copy: reading the maps stalls the GPU for every tile, so a stroke asks here.
  readSettledTile(key: TileKey): Uint16Array {
    this.readback.resolve([key]); // a release may still owe this tile (engine R67)
    return this.mirror.read(key);
  }

  writeTile(key: TileKey, halfFloats: Uint16Array): void {
    this.readback.resolve([key]);
    this.mirror.set(key, halfFloats); // first: if the maps cannot be written, a rebuild still restores this tile from the mirror
    this.maps().writeTile(key, halfFloats);
  }

  // Engine R68: an undo step of many tiles. The CPU copy takes the arrays, and each layer's maps are written once, over the
  // rectangle around its tiles, from that copy.
  writeTiles(tiles: TileContents[]): void {
    this.readback.resolve(tiles.map((tile) => tile.key));
    const bounds = new Map<number, { left: number; bottom: number; right: number; top: number }>();
    for (const { key, halfFloats } of tiles) {
      this.mirror.adopt(key, halfFloats); // first, as in writeTile
      const box = bounds.get(key.layer) ?? { left: key.tx, bottom: key.ty, right: key.tx, top: key.ty };
      bounds.set(key.layer, { left: Math.min(box.left, key.tx), bottom: Math.min(box.bottom, key.ty), right: Math.max(box.right, key.tx), top: Math.max(box.top, key.ty) });
    }
    const maps = this.maps();
    for (const [layer, { left, bottom, right, top }] of bounds) {
      const rect = {
        x0: left * BRUSH_TILE_PX,
        y0: bottom * BRUSH_TILE_PX,
        x1: Math.min(maps.mapSizePx, (right + 1) * BRUSH_TILE_PX),
        y1: Math.min(maps.mapSizePx, (top + 1) * BRUSH_TILE_PX),
      };
      maps.writeRect(layer, rect, this.mirror.readRect(layer, rect));
    }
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

  // The painted tiles of one layer, with those a release has not delivered yet.
  keysOfLayer(layer: number): TileKey[] {
    const painted = this.mirror.keysOfLayer(layer);
    if (!this.readback.busy) return painted;
    const all = new Map([...painted, ...this.readback.keysOfLayer(layer)].map((key) => [`${key.tx}/${key.ty}`, key]));
    return [...all.values()];
  }

  keysOfAllLayers(): TileKey[] {
    return Array.from({ length: LAYER_COUNT }, (_, layer) => this.keysOfLayer(layer)).flat();
  }

  // R65: the largest brush value the tile holds, or Infinity while a release still owes the tile (it may hold anything).
  highestStored(key: TileKey): number {
    return this.readback.isPending(key) ? Infinity : this.mirror.highest(key);
  }

  // Engine R67, R68: `write` changes the maps in the tile-aligned rectangles at once; the changed tiles (of `keys`, when given)
  // then come back without stalling, into the CPU copy and into the entry `open` makes.
  release(rects: LayerRect[], write: () => void, open: () => ReleaseEntry, keys?: TileKey[]): void {
    this.readback.issueAll(); // an earlier release's copies must be taken before the maps change again
    write();
    const entry = open();
    const lost = (): void => {
      const { values, tiles } = entry.abandon();
      for (const { key, halfFloats } of tiles) this.mirror.adopt(key, halfFloats); // the CPU copy only: the maps are gone or rebuilt from it
      this.undone(values);
    };
    this.readback.start(rects, entry.record, entry.finish, keys ? { keys, lost } : { lost });
  }

  // R70: brings what is still on its way across before returning.
  settleNow(): void {
    this.readback.finishNow();
  }

  // Whether a release is still on its way back.
  get busy(): boolean {
    return this.readback.busy;
  }

  settled(): Promise<void> {
    return this.readback.settled();
  }

  // The context is lost or the session is gone: a release not delivered is undone, in the CPU copy and the history (R70).
  cancel(): void {
    this.readback.cancel();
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

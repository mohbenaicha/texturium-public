import { DataUtils } from 'three';
import { BRUSH_TILE_PX } from '../weights/brushMaps';
import type { PixelRect } from '../weights/brushPass';
import type { TileKey } from '../weights/undoStack';
import type { BrushTileRecord } from './sessionTypes';

const LAYER_COUNT = 6;
export const NEUTRAL_HALF = 0x3c00; // 1.0 as a half float: unbrushed
const NEGATIVE_BIT = 0x8000;
const NEUTRAL_TILE = new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX).fill(NEUTRAL_HALF); // shared, never written

const nameOf = ({ layer, tx, ty }: TileKey): string => `${layer}/${tx}/${ty}`;

function parseName(name: string): TileKey {
  const [layer, tx, ty] = name.split('/').map(Number);
  return { layer: layer!, tx: tx!, ty: ty! };
}

// The first rejected record (wrong layer, outside the map, wrong size or length), or undefined when all fit a map of mapSizePx.
export function findInvalidTileRecord(records: BrushTileRecord[], mapSizePx: number): BrushTileRecord | undefined {
  const tilesPerSide = Math.ceil(mapSizePx / BRUSH_TILE_PX);
  return records.find(
    (r) =>
      !Number.isInteger(r.layerIndex) || r.layerIndex < 0 || r.layerIndex >= LAYER_COUNT ||
      !Number.isInteger(r.tx) || r.tx < 0 || r.tx >= tilesPerSide ||
      !Number.isInteger(r.ty) || r.ty < 0 || r.ty >= tilesPerSide ||
      r.size !== BRUSH_TILE_PX ||
      r.halfFloats.length !== BRUSH_TILE_PX * BRUSH_TILE_PX,
  );
}

// R38: the session's CPU copy of the edited brush tiles (8 KiB each, painted tiles only). It is what exportState reports from
// and what a rebuild after context loss writes back into new brush maps. A tile counts as painted unless every pixel inside
// the map is gain 1.0; the padding of tiles on the right and bottom edge is ignored.
// A stored array is never written again, only replaced (engine R68): export and undo share it instead of copying.
export class BrushTileMirror {
  private current = new Map<string, Uint16Array>();
  private exported = new Map<string, Uint16Array>();
  private dirty = new Set<string>(); // written since the last export
  private highestValues = new WeakMap<Uint16Array, number>();

  constructor(private readonly mapSizePx: number) {}

  // Tiles the store already holds: they are the baseline of the next export.
  seed(records: BrushTileRecord[]): void {
    for (const r of records) {
      const key = { layer: r.layerIndex, tx: r.tx, ty: r.ty };
      if (this.isNeutral(key, r.halfFloats)) continue;
      const own = r.halfFloats.slice();
      this.current.set(nameOf(key), own);
      this.exported.set(nameOf(key), own);
      this.highest(key);
    }
  }

  // The tile's new contents. A tile that is all 1.0 is dropped from the painted set.
  set(key: TileKey, halfFloats: Uint16Array): void {
    this.adopt(key, halfFloats.slice());
  }

  // As set, keeping the array itself: the caller must not write it again.
  adopt(key: TileKey, halfFloats: Uint16Array): void {
    const name = nameOf(key);
    if (this.isNeutral(key, halfFloats)) this.current.delete(name);
    else this.current.set(name, halfFloats);
    this.dirty.add(name);
    this.highest(key); // now, tile by tile, so a release asking about a whole map later does no scanning (engine R68)
  }

  // A copy of the tile's contents, 1.0 everywhere for a tile that is not painted.
  read(key: TileKey): Uint16Array {
    return this.peek(key).slice();
  }

  // The tile's contents without copying; the caller must not write it.
  peek(key: TileKey): Uint16Array {
    return this.current.get(nameOf(key)) ?? NEUTRAL_TILE;
  }

  // One layer's rectangle as the maps hold it, rows from the bottom. The rectangle starts on a tile corner and lies in the map.
  readRect(layer: number, rect: PixelRect): Uint16Array {
    const width = rect.x1 - rect.x0;
    const out = new Uint16Array(width * (rect.y1 - rect.y0));
    for (let bottom = rect.y0; bottom < rect.y1; bottom += BRUSH_TILE_PX) {
      for (let left = rect.x0; left < rect.x1; left += BRUSH_TILE_PX) {
        const tile = this.peek({ layer, tx: left / BRUSH_TILE_PX, ty: bottom / BRUSH_TILE_PX });
        const columns = Math.min(BRUSH_TILE_PX, rect.x1 - left);
        const rows = Math.min(BRUSH_TILE_PX, rect.y1 - bottom);
        for (let y = 0; y < rows; y += 1) out.set(tile.subarray(y * BRUSH_TILE_PX, y * BRUSH_TILE_PX + columns), (bottom - rect.y0 + y) * width + (left - rect.x0));
      }
    }
    return out;
  }

  // Whether two contents of this tile agree inside the map.
  sameTile(key: TileKey, a: Uint16Array, b: Uint16Array): boolean {
    return a === b || this.sameInsideMap(key, a, b);
  }

  // R65: the largest brush value the tile holds inside the map (negative values count as 0), 1 when unbrushed. Kept per array.
  highest(key: TileKey): number {
    const halfFloats = this.current.get(nameOf(key));
    if (!halfFloats) return 1;
    let value = this.highestValues.get(halfFloats);
    if (value === undefined) {
      const { w, h } = this.validExtent(key);
      let top = 0; // positive half floats order as their bits do
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const half = halfFloats[y * BRUSH_TILE_PX + x]!;
          if (half < NEGATIVE_BIT && half > top) top = half;
        }
      }
      value = DataUtils.fromHalfFloat(top);
      this.highestValues.set(halfFloats, value);
    }
    return value;
  }

  clearLayer(layer: number): void {
    for (const name of [...this.current.keys()]) {
      if (parseName(name).layer !== layer) continue;
      this.current.delete(name);
      this.dirty.add(name);
    }
  }

  clearAll(): void {
    for (const name of this.current.keys()) this.dirty.add(name);
    this.current.clear();
  }

  keysOfLayer(layer: number): TileKey[] {
    const prefix = `${layer}/`;
    const keys: TileKey[] = [];
    for (const name of this.current.keys()) if (name.startsWith(prefix)) keys.push(parseName(name));
    return keys;
  }

  // Copies of every painted tile, in no particular order (for rebuilding the brush maps).
  listTiles(): BrushTileRecord[] {
    return [...this.current].map(([name, halfFloats]) => this.toRecord(parseName(name), halfFloats.slice()));
  }

  // Every tile that differs from the last export (or from the seed): painted tiles with new contents, and neutral tiles for
  // tiles the store holds that are now all 1.0. The result becomes the new baseline. Only tiles written since are looked at.
  exportChanges(): BrushTileRecord[] {
    const changes: BrushTileRecord[] = [];
    for (const name of this.dirty) {
      const key = parseName(name);
      const now = this.current.get(name);
      const before = this.exported.get(name);
      if (now) {
        if (!before || !this.sameTile(key, before, now)) changes.push(this.toRecord(key, now));
        this.exported.set(name, now);
      } else if (before) {
        changes.push(this.toRecord(key, new Uint16Array(NEUTRAL_TILE)));
        this.exported.delete(name);
      }
    }
    this.dirty.clear();
    return changes;
  }

  private toRecord({ layer, tx, ty }: TileKey, halfFloats: Uint16Array): BrushTileRecord {
    return { layerIndex: layer, tx, ty, size: BRUSH_TILE_PX, halfFloats };
  }

  // Width and height of the tile's part that lies inside the map.
  private validExtent({ tx, ty }: TileKey): { w: number; h: number } {
    return {
      w: Math.min(BRUSH_TILE_PX, this.mapSizePx - tx * BRUSH_TILE_PX),
      h: Math.min(BRUSH_TILE_PX, this.mapSizePx - ty * BRUSH_TILE_PX),
    };
  }

  private isNeutral(key: TileKey, halfFloats: Uint16Array): boolean {
    const { w, h } = this.validExtent(key);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (halfFloats[y * BRUSH_TILE_PX + x] !== NEUTRAL_HALF) return false;
    return true;
  }

  private sameInsideMap(key: TileKey, a: Uint16Array, b: Uint16Array): boolean {
    const { w, h } = this.validExtent(key);
    for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) if (a[y * BRUSH_TILE_PX + x] !== b[y * BRUSH_TILE_PX + x]) return false;
    return true;
  }
}

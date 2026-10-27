import { BRUSH_TILE_PX } from '../weights/brushMaps';
import type { TileKey } from '../weights/undoStack';
import type { BrushTileRecord } from './sessionTypes';

const LAYER_COUNT = 6;
const NEUTRAL_HALF = 0x3c00; // gain 1.0 as a half float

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
export class BrushTileMirror {
  private current = new Map<string, Uint16Array>();
  private exported = new Map<string, Uint16Array>();

  constructor(private readonly mapSizePx: number) {}

  // Tiles the store already holds: they are the baseline of the next export.
  seed(records: BrushTileRecord[]): void {
    for (const r of records) {
      const key = { layer: r.layerIndex, tx: r.tx, ty: r.ty };
      if (this.isNeutral(key, r.halfFloats)) continue;
      this.current.set(nameOf(key), r.halfFloats.slice());
      this.exported.set(nameOf(key), r.halfFloats.slice());
    }
  }

  // The tile's new contents. A tile that is all 1.0 is dropped from the painted set.
  set(key: TileKey, halfFloats: Uint16Array): void {
    if (this.isNeutral(key, halfFloats)) this.current.delete(nameOf(key));
    else this.current.set(nameOf(key), halfFloats.slice());
  }

  // A copy of the tile's contents, 1.0 everywhere for a tile that is not painted.
  read(key: TileKey): Uint16Array {
    return this.current.get(nameOf(key))?.slice() ?? new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX).fill(NEUTRAL_HALF);
  }

  clearLayer(layer: number): void {
    for (const name of [...this.current.keys()]) if (parseName(name).layer === layer) this.current.delete(name);
  }

  clearAll(): void {
    this.current.clear();
  }

  keysOfLayer(layer: number): TileKey[] {
    return [...this.current.keys()].map(parseName).filter((key) => key.layer === layer);
  }

  // Copies of every painted tile, in no particular order (for rebuilding the brush maps).
  listTiles(): BrushTileRecord[] {
    return [...this.current].map(([name, halfFloats]) => this.toRecord(parseName(name), halfFloats.slice()));
  }

  // Every tile that differs from the last export (or from the seed): painted tiles with new contents, and neutral tiles for
  // tiles the store holds that are now all 1.0. The result becomes the new baseline.
  exportChanges(): BrushTileRecord[] {
    const changes: BrushTileRecord[] = [];
    for (const [name, halfFloats] of this.current) {
      const before = this.exported.get(name);
      if (!before || !this.sameInsideMap(parseName(name), before, halfFloats)) changes.push(this.toRecord(parseName(name), halfFloats.slice()));
    }
    for (const name of this.exported.keys()) {
      if (!this.current.has(name)) changes.push(this.toRecord(parseName(name), new Uint16Array(BRUSH_TILE_PX * BRUSH_TILE_PX).fill(NEUTRAL_HALF)));
    }
    this.exported = new Map([...this.current].map(([name, halfFloats]) => [name, halfFloats.slice()]));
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

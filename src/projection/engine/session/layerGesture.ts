// Engine R63-R66: the Layer drag of a level set that is shown by uniforms and not in the brush maps yet: what moved since it
// began, and where its release has to write.
import type { ShaderMaterial, Vector3 } from 'three';
import { BRUSH_TILE_PX } from '../weights/brushMaps';
import type { PixelRect } from '../weights/brushPass';
import { EXCLUSIVE_VALUE_START } from '../weights/layerExclusivity';
import { addDragStep, computeLevel, computeStoredBrush, moveLevel, NO_DRAG_STEPS } from '../weights/levelRule';
import type { LayerRect, OpenDrag } from '../weights/releaseDrag';
import type { TileKey } from '../weights/undoStack';
import type { LayerDrag } from './layerWeightState';

export interface PaintedTiles {
  keysOfLayer(layer: number): TileKey[];
  highestStored(key: TileKey): number; // the largest brush value the tile may hold
}

interface Recorded extends OpenDrag {
  op: LayerDrag['op'];
  total: number; // the movements added up
}

// The tile-aligned rectangle around the tiles, clipped to the map; undefined for none.
function boundTiles(keys: TileKey[], mapSizePx: number): PixelRect | undefined {
  let [left, bottom, right, top] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { tx, ty } of keys) {
    left = Math.min(left, tx);
    bottom = Math.min(bottom, ty);
    right = Math.max(right, tx);
    top = Math.max(top, ty);
  }
  if (left === Infinity) return undefined;
  return {
    x0: left * BRUSH_TILE_PX,
    y0: bottom * BRUSH_TILE_PX,
    x1: Math.min(mapSizePx, (right + 1) * BRUSH_TILE_PX),
    y1: Math.min(mapSizePx, (top + 1) * BRUSH_TILE_PX),
  };
}

// Per layer, the tile-aligned rectangle around that layer's tiles, clipped to the map.
export function computeLayerBounds(keys: TileKey[], mapSizePx: number): LayerRect[] {
  const byLayer = new Map<number, TileKey[]>();
  for (const key of keys) {
    const own = byLayer.get(key.layer);
    if (own) own.push(key);
    else byLayer.set(key.layer, [key]);
  }
  return [...byLayer].map(([layer, own]) => ({ layer, rect: boundTiles(own, mapSizePx)! }));
}

export class LayerGesture {
  private drag: Recorded | undefined;

  get open(): OpenDrag | undefined {
    return this.drag;
  }

  // R65: whether this drag may take overlaps over.
  get raises(): boolean {
    return this.drag?.kind === 'steps' && this.drag.total > 0;
  }

  // Whether a further movement of this kind belongs to the open drag; one that does not needs it released first.
  accepts(op: LayerDrag['op'], active: boolean[]): boolean {
    return !this.drag || (this.drag.op === op && this.drag.dragged.every((flag, i) => flag === active[i]));
  }

  // One movement. `amount` is the applied (clamped) amount; `valuesBefore` and `active` count only for the first one.
  record(op: LayerDrag['op'], amount: number, valuesBefore: number[], active: boolean[]): void {
    this.drag ??= { op, kind: op === 'add-remove' ? 'steps' : 'offset', baseValues: [...valuesBefore], steps: NO_DRAG_STEPS, dragged: [...active], total: 0 };
    if (op === 'add-remove') this.drag.steps = addDragStep(this.drag.steps, amount);
    this.drag.total += amount;
  }

  clear(): void {
    this.drag = undefined;
  }

  // R66: the rectangles whose brush values the release can change. A dragged layer changes only where it is painted. Another
  // layer changes only if this drag can take over, and only where it stands above the exclusive start.
  planRects(values: number[], enabled: boolean[], mapSizePx: number, tiles: PaintedTiles): LayerRect[] {
    const drag = this.drag;
    if (!drag) return [];
    const reaches =
      this.raises &&
      drag.dragged.some((dragged, layer) => {
        if (!dragged || !enabled[layer]) return false;
        const highest = tiles.keysOfLayer(layer).reduce((top, key) => Math.max(top, tiles.highestStored(key)), 1);
        return moveLevel(computeLevel(drag.baseValues[layer]!, highest), drag.steps) > EXCLUSIVE_VALUE_START;
      });
    const rects: LayerRect[] = [];
    drag.dragged.forEach((dragged, layer) => {
      if (!enabled[layer]) return;
      let rect: PixelRect | undefined;
      if (dragged) rect = boundTiles(tiles.keysOfLayer(layer), mapSizePx);
      else if (reaches) {
        const threshold = computeStoredBrush(EXCLUSIVE_VALUE_START, values[layer]!);
        rect =
          threshold < 1 // unbrushed already stands above the start
            ? { x0: 0, y0: 0, x1: mapSizePx, y1: mapSizePx }
            : boundTiles(tiles.keysOfLayer(layer).filter((key) => tiles.highestStored(key) > threshold), mapSizePx);
      }
      if (rect) rects.push({ layer, rect });
    });
    return rects;
  }

  // The uniforms the live blend shows the open drag with (reproject/shaders/dragLevel.glsl).
  showOn(material: ShaderMaterial): void {
    const uniforms = material.uniforms;
    uniforms.uDragKind!.value = this.drag ? (this.drag.kind === 'steps' ? 1 : 2) : 0;
    uniforms.uRaise!.value = this.raises ? 1 : 0;
    if (!this.drag) return;
    uniforms.uBaseValue!.value = [...this.drag.baseValues];
    (uniforms.uDragSteps!.value as Vector3).set(this.drag.steps.shift, this.drag.steps.floor, this.drag.steps.ceiling);
    uniforms.uDragged!.value = this.drag.dragged.map((flag) => (flag ? 1 : 0));
    // R65, R68: the blend holds the other layers while it goes through them, so the moved ones come first.
    const layers = this.drag.dragged.map((_, layer) => layer);
    uniforms.uOrder!.value = [...layers.filter((layer) => this.drag!.dragged[layer]), ...layers.filter((layer) => !this.drag!.dragged[layer])];
  }
}

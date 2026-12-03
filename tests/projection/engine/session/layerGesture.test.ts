import { ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { computeLayerBounds, LayerGesture, type PaintedTiles } from '../../../../src/projection/engine/session/layerGesture';
import { computeStoredBrush, moveLevel } from '../../../../src/projection/engine/weights/levelRule';
import type { TileKey } from '../../../../src/projection/engine/weights/undoStack';

const MAP_PX = 256; // 4 x 4 tiles
const ENABLED = [true, true, true, false, false, false];
const only = (...layers: number[]): boolean[] => Array.from({ length: 6 }, (_, i) => layers.includes(i));
const values = (...v: number[]): number[] => Array.from({ length: 6 }, (_, i) => v[i] ?? 0.5);

// Painted tiles as [layer, tx, ty, largest stored brush value].
function painted(...tiles: [number, number, number, number][]): PaintedTiles {
  const find = (key: TileKey) => tiles.find(([l, tx, ty]) => l === key.layer && tx === key.tx && ty === key.ty);
  return {
    keysOfLayer: (layer) => tiles.filter(([l]) => l === layer).map(([l, tx, ty]) => ({ layer: l, tx, ty })),
    highestStored: (key) => find(key)?.[3] ?? 1,
  };
}

const material = () =>
  new ShaderMaterial({
    uniforms: {
      uDragKind: { value: 0 },
      uBaseValue: { value: [0, 0, 0, 0, 0, 0] },
      uDragSteps: { value: new Vector3() },
      uDragged: { value: [0, 0, 0, 0, 0, 0] },
      uRaise: { value: 0 },
      uOrder: { value: [0, 1, 2, 3, 4, 5] },
    },
  });

describe('computeLayerBounds', () => {
  it('engine R68 gives each layer the tile-aligned rectangle around its own tiles, clipped to the map', () => {
    const keys = [{ layer: 2, tx: 3, ty: 0 }, { layer: 0, tx: 1, ty: 1 }, { layer: 2, tx: 1, ty: 2 }];
    expect(computeLayerBounds(keys, 200)).toEqual([
      { layer: 2, rect: { x0: 64, y0: 0, x1: 200, y1: 192 } },
      { layer: 0, rect: { x0: 64, y0: 64, x1: 128, y1: 128 } },
    ]);
    expect(computeLayerBounds([], 200)).toEqual([]);
  });
});

describe('LayerGesture', () => {
  it('engine R63 a run of Add/Remove movements stays one gesture from the values it began at', () => {
    const gesture = new LayerGesture();
    expect(gesture.open).toBeUndefined();
    gesture.record('add-remove', 0.2, values(0.5), only(0));
    gesture.record('add-remove', -0.05, values(0.7), only(0));
    expect(gesture.open).toMatchObject({ kind: 'steps', baseValues: values(0.5), dragged: only(0) });
    expect(gesture.open!.steps.shift).toBeCloseTo(0.15);
    expect(moveLevel(0.5, gesture.open!.steps)).toBeGreaterThan(0.5);
  });

  it('engine R63 another operation or other active layers do not fit the open gesture', () => {
    const gesture = new LayerGesture();
    expect(gesture.accepts('equalize', only(1))).toBe(true); // nothing open
    gesture.record('add-remove', 0.1, values(), only(0));
    expect(gesture.accepts('add-remove', only(0))).toBe(true);
    expect(gesture.accepts('equalize', only(0))).toBe(false);
    expect(gesture.accepts('add-remove', only(0, 1))).toBe(false);
    gesture.clear();
    expect(gesture.open).toBeUndefined();
  });

  it('engine R65 only an Add/Remove whose movements add up to more than zero raises', () => {
    const gesture = new LayerGesture();
    gesture.record('add-remove', 0.3, values(), only(0));
    expect(gesture.raises).toBe(true);
    gesture.record('add-remove', -0.3, values(), only(0));
    expect(gesture.raises).toBe(false);
    gesture.clear();
    gesture.record('equalize', 0.5, values(), only(0));
    expect(gesture.raises).toBe(false);
  });

  it('engine R66 a drag that cannot take over rewrites only the painted bounds of the dragged layers', () => {
    const gesture = new LayerGesture();
    gesture.record('add-remove', -0.2, values(0.5, 0.95), only(0, 2));
    const rects = gesture.planRects(values(0.3, 0.95), ENABLED, MAP_PX, painted([0, 1, 0, 1.2], [0, 2, 3, 0.4], [1, 0, 0, 2]));
    expect(rects).toEqual([{ layer: 0, rect: { x0: 64, y0: 0, x1: 192, y1: 256 } }]);
  });

  it('engine R65 an upward drag that stays below the exclusive start leaves the other layers alone', () => {
    const gesture = new LayerGesture();
    gesture.record('add-remove', 0.1, values(0.2, 0.95), only(0));
    expect(gesture.planRects(values(0.3, 0.95), ENABLED, MAP_PX, painted())).toEqual([]);
  });

  it('engine R65 an upward drag into the exclusive range rewrites the whole map of a layer above the start and the high tiles of one below', () => {
    const gesture = new LayerGesture();
    gesture.record('add-remove', 1, values(0.5, 0.95, 0.5), only(0));
    const high = computeStoredBrush(0.95, 0.5);
    const rects = gesture.planRects(values(1, 0.95, 0.5), ENABLED, 100, painted([2, 1, 1, high], [2, 0, 0, 1.1]));
    expect(rects).toEqual([
      { layer: 1, rect: { x0: 0, y0: 0, x1: 100, y1: 100 } },
      { layer: 2, rect: { x0: 64, y0: 64, x1: 100, y1: 100 } }, // clipped to the map
    ]);
  });

  it('engine R65 a brushed patch of a dragged layer can take over though the layer value stays low', () => {
    const gesture = new LayerGesture();
    gesture.record('add-remove', 0.05, values(0.2, 0.95), only(0));
    const patch = painted([0, 0, 0, computeStoredBrush(0.89, 0.2)]);
    const rects = gesture.planRects(values(0.25, 0.95), ENABLED, MAP_PX, patch);
    expect(rects.map((r) => r.layer)).toEqual([0, 1]);
  });

  it('engine R65 R68 the material lists the layers the drag moves first, so the blend holds the others in one pass', () => {
    const gesture = new LayerGesture();
    const shown = material();
    gesture.record('add-remove', 0.2, values(0.5), only(2, 4));
    gesture.showOn(shown);
    expect(shown.uniforms.uOrder!.value).toEqual([2, 4, 0, 1, 3, 5]);
  });

  it('engine R66 the material carries the open drag and nothing once cleared', () => {
    const gesture = new LayerGesture();
    const shown = material();
    gesture.record('add-remove', 0.2, values(0.5), only(1));
    gesture.showOn(shown);
    expect(shown.uniforms.uDragKind!.value).toBe(1);
    expect(shown.uniforms.uBaseValue!.value).toEqual(values(0.5));
    expect((shown.uniforms.uDragSteps!.value as Vector3).x).toBeCloseTo(0.2);
    expect(shown.uniforms.uDragged!.value).toEqual([0, 1, 0, 0, 0, 0]);
    expect(shown.uniforms.uRaise!.value).toBe(1);
    gesture.clear();
    gesture.showOn(shown);
    expect(shown.uniforms.uDragKind!.value).toBe(0);
    expect(shown.uniforms.uRaise!.value).toBe(0);
    gesture.record('equalize', -0.2, values(0.5), only(1));
    gesture.showOn(shown);
    expect(shown.uniforms.uDragKind!.value).toBe(2);
    expect(shown.uniforms.uRaise!.value).toBe(0);
  });
});

import { describe, expect, it, vi } from 'vitest';
import { createCameraRecord } from '../../../support/fakeRenderer';
import { BRUSH_TILE_PX, listTilesInRect } from '../../../../src/projection/engine/weights/brushMaps';
import { computeStampRect, stampBrush } from '../../../../src/projection/engine/weights/stampBrush';
import type { WebGLRenderer } from 'three';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import type { BrushMaps } from '../../../../src/projection/engine/weights/brushMaps';

describe('listTilesInRect', () => {
  it('R29 lists the 64x64 tiles a pixel rectangle touches, row by row', () => {
    expect(BRUSH_TILE_PX).toBe(64);
    expect(listTilesInRect(820, { x0: 0, y0: 0, x1: 64, y1: 64 })).toEqual([{ tx: 0, ty: 0 }]);
    expect(listTilesInRect(820, { x0: 60, y0: 0, x1: 70, y1: 10 })).toEqual([
      { tx: 0, ty: 0 },
      { tx: 1, ty: 0 },
    ]);
    expect(listTilesInRect(820, { x0: 60, y0: 60, x1: 70, y1: 70 })).toHaveLength(4);
  });

  it('R29 the last tiles of a map that is not a multiple of 64 are included, nothing past them', () => {
    expect(listTilesInRect(820, { x0: 780, y0: 800, x1: 820, y1: 820 })).toEqual([{ tx: 12, ty: 12 }]);
  });

  it('R29 an empty or outside rectangle has no tiles', () => {
    expect(listTilesInRect(820, { x0: 10, y0: 10, x1: 10, y1: 20 })).toEqual([]);
    expect(listTilesInRect(820, { x0: 900, y0: 0, x1: 950, y1: 10 })).toEqual([]);
  });
});

describe('computeStampRect', () => {
  const camera = createCameraRecord('core-0'); // looks down -z from (0, 0, 3), half-size 1

  it('R24 the rectangle covers the stamp sphere as it projects into the layer image', () => {
    // t = 100, half = 1: the point at the origin is pixel 50, radius 0.1 is 5 pixels.
    const rect = computeStampRect(camera, 100, [0, 0, 0], 0.1)!;
    expect(rect.x0).toBeLessThanOrEqual(45);
    expect(rect.x1).toBeGreaterThanOrEqual(55);
    expect(rect.y0).toBeLessThanOrEqual(45);
    expect(rect.y1).toBeGreaterThanOrEqual(55);
    expect(rect.x1 - rect.x0).toBeLessThanOrEqual(14);
  });

  it('R24 depth does not change the rectangle (the layer is orthographic)', () => {
    expect(computeStampRect(camera, 100, [0.2, -0.3, -1], 0.1)).toEqual(computeStampRect(camera, 100, [0.2, -0.3, 1], 0.1));
  });

  it('R24 a stamp that reaches over the image edge is clipped to the image', () => {
    const rect = computeStampRect(camera, 100, [1.05, 0, 0], 0.1)!;
    expect(rect.x1).toBe(100);
    expect(rect.x0).toBeGreaterThan(90);
  });

  it('R24 a stamp wholly outside the layer image has no rectangle', () => {
    expect(computeStampRect(camera, 100, [3, 0, 0], 0.5)).toBeNull();
    expect(computeStampRect(camera, 100, [0, -2, 0], 0.5)).toBeNull();
  });

  it('view-projection R3 the rectangle follows the view size of the layer', () => {
    const wide = { ...camera, frustum: { ...camera.frustum, left: -2, right: 2, bottom: -2, top: 2 } };
    // Half-size 2: x = 1 is pixel 75 of 100, and radius 0.25 is 6.25 pixels.
    expect(computeStampRect(wide, 100, [1, 0, 0], 0.25)).toEqual({ x0: 67, y0: 42, x1: 83, y1: 58 });
  });
});

describe('bas-relief computeStampRect', () => {
  // The same view with rays converging: lateral scale 1 at depth 1 (z = 2) and 0.6 at depth 5 (z = -2).
  const relief = { ...createCameraRecord('core-0'), relief: { planeDistance: 1, shrinkPerUnit: 0.1 } };

  it('bas-relief R9 contains every surface point of the stamp sphere', () => {
    const rect = computeStampRect(relief, 100, [0.3, 0, -1.5], 0.2)!;
    for (const [x, y, z] of [[0.5, 0, -1.5], [0.1, 0, -1.5], [0.3, 0.2, -1.5], [0.3, 0, -1.7], [0.3, 0, -1.3]] as const) {
      const scale = 1 - 0.1 * (3 - z - 1);
      const px = ((x / scale) * 0.5 + 0.5) * 100;
      const py = ((y / scale) * 0.5 + 0.5) * 100;
      expect(px).toBeGreaterThanOrEqual(rect.x0);
      expect(px).toBeLessThanOrEqual(rect.x1);
      expect(py).toBeGreaterThanOrEqual(rect.y0);
      expect(py).toBeLessThanOrEqual(rect.y1);
    }
  });

  it('bas-relief R9 a large brush near the far side takes its bounds from the clamped depth ends, not from its centre', () => {
    const wide = { ...relief, frustum: { ...relief.frustum, left: -4, right: 4, bottom: -4, top: 4 } };
    // Centre at depth 4, radius 1.5: the box runs from depth 2.5 to 5.5, cut at far = 5. Lateral scale 0.85 there and 0.6 here.
    // x spans -0.9..2.1 and y -1.5..1.5; each edge is farthest out at depth 5, where the image half-width is 4 * 0.6 = 2.4.
    // Pixels 31.25..93.75 and 18.75..81.25, one pixel wider.
    expect(computeStampRect(wide, 100, [0.6, 0, -1], 1.5)).toEqual({ x0: 30, y0: 17, x1: 95, y1: 83 });
  });

  it('bas-relief R9 a brush that reaches past the convergence point is clamped to the depth range', () => {
    // Radius 8 reaches depth 11 and more, where the lateral scale is zero or less. Clamped to 1..5 the box stays in front.
    expect(computeStampRect(relief, 100, [0, 0, -2], 8)).toEqual({ x0: 0, y0: 0, x1: 100, y1: 100 });
    const small = computeStampRect(relief, 100, [0, 0, -2], 0.1)!;
    expect(small.x0).toBeLessThanOrEqual(41);
    expect(small.x1).toBeGreaterThanOrEqual(59);
  });
});

describe('stampBrush without anything to write', () => {
  // These calls return before any GPU work, so the renderer, resources and maps are never touched.
  const renderer = {} as WebGLRenderer;
  const core = { cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)) } as unknown as CoreResources;
  const brush = { mapSizePx: 100 } as BrushMaps;
  const stamp = { point: [0, 0, 0] as [number, number, number], radiusWorld: 0.1, hardness: 1, strength: 0.5, op: 'add' as const };
  const values = [0.5, 0.5, 0.5, 0.5, 0.5, 0.5];

  it('R24 a stamp with no radius, or a radius that is not a number, writes nothing and reports no tiles', () => {
    const beforeWrite = vi.fn();
    expect(stampBrush(renderer, brush, core, { ...stamp, radiusWorld: 0 }, [true, true, true, true, true, true], values, beforeWrite)).toEqual([]);
    expect(stampBrush(renderer, brush, core, { ...stamp, radiusWorld: Number.NaN }, [true, true, true, true, true, true], values, beforeWrite)).toEqual([]);
    expect(beforeWrite).not.toHaveBeenCalled();
  });

  it('R24 a stamp with every layer inactive, or the point outside every layer image, writes nothing', () => {
    const beforeWrite = vi.fn();
    expect(stampBrush(renderer, brush, core, stamp, [false, false, false, false, false, false], values, beforeWrite)).toEqual([]);
    expect(stampBrush(renderer, brush, core, { ...stamp, point: [9, 9, 0] }, [true, true, true, true, true, true], values, beforeWrite)).toEqual([]);
    expect(beforeWrite).not.toHaveBeenCalled();
  });
});

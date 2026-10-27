import { describe, expect, it } from 'vitest';
import { centreView, clampZoom, FITTED_VIEW, panViewBy, resizeView, uvToClip, zoomViewAt } from '../../../src/app/uv/uvView';

describe('uvView', () => {
  it('viewport-layout R7 the zoom stays between 100 and 800 percent', () => {
    expect(clampZoom(20)).toBe(100);
    expect(clampZoom(450)).toBe(450);
    expect(clampZoom(5000)).toBe(800);
  });

  it('viewport-layout R7 a slider zoom centres the picture in the frame', () => {
    expect(centreView(200, 300)).toEqual({ zoom: 200, x: -150, y: -150 });
    expect(centreView(100, 300)).toEqual(FITTED_VIEW);
  });

  it('viewport-layout R7 a wheel turn keeps the picture point under the pointer where it was', () => {
    const start = { zoom: 200, x: -100, y: -60 };
    const pointer = { x: 120, y: 80 };
    const next = zoomViewAt(start, -200, 0, pointer, 300);
    const before = { u: (pointer.x - start.x) / 600, w: (pointer.y - start.y) / 600 };
    const side = (300 * next.zoom) / 100;
    expect((pointer.x - next.x) / side).toBeCloseTo(before.u, 9);
    expect((pointer.y - next.y) / side).toBeCloseTo(before.w, 9);
    expect(next.zoom).toBeGreaterThan(200);
  });

  it('viewport-layout R7 a wheel that reports lines turns further than one that reports pixels', () => {
    const pixels = zoomViewAt(FITTED_VIEW, -5, 0, { x: 0, y: 0 }, 300);
    const lines = zoomViewAt(FITTED_VIEW, -5, 1, { x: 0, y: 0 }, 300);
    expect(lines.zoom).toBeGreaterThan(pixels.zoom);
  });

  it('viewport-layout R7 a wheel turn past the limit returns the same view', () => {
    expect(zoomViewAt(FITTED_VIEW, 300, 0, { x: 5, y: 5 }, 300)).toBe(FITTED_VIEW);
  });

  it('viewport-layout R7 a drag moves the picture but never lets its edge into the frame', () => {
    const start = { zoom: 200, x: -150, y: -150 };
    expect(panViewBy(start, 40, -30, 300)).toEqual({ zoom: 200, x: -110, y: -180 });
    expect(panViewBy(start, 999, 999, 300)).toEqual({ zoom: 200, x: 0, y: 0 });
    expect(panViewBy(start, -999, -999, 300)).toEqual({ zoom: 200, x: -300, y: -300 });
    expect(panViewBy(FITTED_VIEW, 50, 50, 300)).toEqual(FITTED_VIEW);
  });

  it('viewport-layout R7 the clip transform puts the UV corners where the 2D drawing puts them', () => {
    const side = 300;
    const view = { zoom: 200, x: -120, y: -45 };
    const clip = uvToClip(view, side);
    const frameX = (u: number) => view.x + u * side * 2;
    const frameY = (v: number) => view.y + (1 - v) * side * 2;
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [0.3, 0.8]] as const) {
      const x = u * clip.scale + clip.offsetX;
      const y = v * clip.scale + clip.offsetY;
      expect((x + 1) / 2).toBeCloseTo(frameX(u) / side, 9); // clip -1..1 left to right
      expect((1 - y) / 2).toBeCloseTo(frameY(v) / side, 9); // clip +1..-1 top to bottom
    }
  });

  it('viewport-layout R7 a frame that changes size keeps the same part of the picture in view', () => {
    expect(resizeView({ zoom: 200, x: -150, y: -60 }, 300, 150)).toEqual({ zoom: 200, x: -75, y: -30 });
  });
});

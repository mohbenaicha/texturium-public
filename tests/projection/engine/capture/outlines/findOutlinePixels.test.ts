import { describe, expect, it } from 'vitest';
import { CREASE_LINE, NO_LINE, SILHOUETTE_LINE, findOutlinePixels } from '../../../../../src/projection/engine/capture/outlines/findOutlinePixels';

type Texel = { depth: number; tiltDeg?: number } | null;

// A tile described texel by texel: null is background, otherwise a depth and a normal turned `tiltDeg` away from the camera axis.
function find(width: number, height: number, texel: (x: number, y: number) => Texel, depthStep = 0.1): (x: number, y: number) => number {
  const normals = new Float32Array(width * height * 3);
  const depths = new Float32Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const given = texel(x, y);
      if (given === null) continue;
      const tilt = ((given.tiltDeg ?? 0) * Math.PI) / 180;
      normals.set([Math.sin(tilt), 0, Math.cos(tilt)], (y * width + x) * 3);
      depths[y * width + x] = given.depth;
    }
  }
  const lines = findOutlinePixels({ width, height, normals, depths }, depthStep);
  return (x, y) => lines[y * width + x]!;
}

describe('findOutlinePixels', () => {
  it('engine R10 outlines: a model pixel next to background is a silhouette, the inside and the background are not lines', () => {
    const line = find(7, 7, (x, y) => (x >= 1 && x <= 5 && y >= 1 && y <= 5 ? { depth: 1 } : null));
    expect(line(1, 3)).toBe(SILHOUETTE_LINE);
    expect(line(3, 5)).toBe(SILHOUETTE_LINE);
    expect(line(3, 3)).toBe(NO_LINE);
    expect(line(0, 3)).toBe(NO_LINE);
  });

  it('engine R10 outlines: the edge of the tile is no silhouette', () => {
    const line = find(5, 5, () => ({ depth: 1 }));
    expect([line(0, 0), line(4, 2), line(2, 4)]).toEqual([NO_LINE, NO_LINE, NO_LINE]);
  });

  it('engine R10 outlines: at a depth jump only the nearer side gets a crease line', () => {
    const line = find(8, 5, (x) => ({ depth: x < 4 ? 1 : 1.5 }));
    expect(line(3, 2)).toBe(CREASE_LINE);
    expect(line(4, 2)).toBe(NO_LINE);
  });

  it('engine R10 outlines: a depth difference within the step is no line', () => {
    const line = find(8, 5, (x) => ({ depth: x < 4 ? 1 : 1.05 }));
    expect([line(3, 2), line(4, 2)]).toEqual([NO_LINE, NO_LINE]);
  });

  it('engine R10 outlines: normals more than 35 degrees apart draw one line, on the left or upper side', () => {
    const across = find(8, 5, (x) => ({ depth: 1, tiltDeg: x < 4 ? 0 : 40 }));
    expect([across(3, 2), across(4, 2)]).toEqual([CREASE_LINE, NO_LINE]);
    const down = find(5, 8, (_x, y) => ({ depth: 1, tiltDeg: y < 4 ? 0 : 40 }));
    expect([down(2, 3), down(2, 4)]).toEqual([CREASE_LINE, NO_LINE]);
  });

  it('engine R10 outlines: normals 30 degrees apart draw no line', () => {
    const line = find(8, 5, (x) => ({ depth: 1, tiltDeg: x < 4 ? 0 : 30 }));
    expect([line(3, 2), line(4, 2)]).toEqual([NO_LINE, NO_LINE]);
  });

  it('engine R10 outlines: a sharp mesh edge makes a model pixel a crease, never a background one', () => {
    const depths = new Float32Array(25).fill(1);
    depths[0] = 0;
    const normals = new Float32Array(75);
    for (let at = 2; at < 75; at += 3) normals[at] = 1;
    const sharpEdges = new Uint8Array(25);
    sharpEdges[0] = 1;
    sharpEdges[12] = 1;
    const lines = findOutlinePixels({ width: 5, height: 5, normals, depths, sharpEdges }, 0.1);
    expect(lines[12]).toBe(CREASE_LINE);
    expect(lines[0]).toBe(NO_LINE);
  });

  it('engine R10 outlines: a crowded patch of crease pixels is not filled', () => {
    const line = find(11, 11, (x, y) => ({ depth: 1, tiltDeg: (x + y) % 2 === 0 ? 0 : 60 }));
    expect(line(5, 5)).toBe(NO_LINE);
  });
});

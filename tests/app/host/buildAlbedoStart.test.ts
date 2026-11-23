import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { buildAlbedoStart, type StartImage } from '../../../src/app/host/buildAlbedoStart';

// A unit-square quad in UV: triangle 0 is the lower-left half, triangle 1 the upper-right half.
function quad(): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
  geometry.setIndex(new BufferAttribute(Uint32Array.from([0, 1, 2, 3, 2, 1]), 1));
  return geometry;
}
const solid = (r: number, g: number, b: number, width = 2, height = 2): StartImage => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set([r, g, b, 255], i * 4);
  return { width, height, data };
};
const SIZE = 8;
const pixel = (data: Uint8ClampedArray, x: number, y: number): number[] => [...data.slice((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)];

describe('buildAlbedoStart (engine R56)', () => {
  it('engine R56 each visible texel holds the albedo of its triangle\'s material, resampled to the bake size', () => {
    const start = buildAlbedoStart({ geometry: quad(), materialOfTriangle: Uint32Array.from([0, 1]), images: [solid(200, 0, 0), solid(0, 0, 200, 4, 4)], sizePx: SIZE });
    expect(start).toHaveLength(SIZE * SIZE * 4);
    expect(pixel(start, 0, 0)).toEqual([200, 0, 0, 255]); // lower-left triangle: material 0
    expect(pixel(start, 7, 7)).toEqual([0, 0, 200, 255]); // upper-right triangle: material 1
  });

  it('engine R56 a material with no albedo gives opaque black under its triangles, and the other material is unaffected', () => {
    const start = buildAlbedoStart({ geometry: quad(), materialOfTriangle: Uint32Array.from([0, 1]), images: [solid(200, 0, 0), null], sizePx: SIZE });
    expect(pixel(start, 0, 0)).toEqual([200, 0, 0, 255]);
    expect(pixel(start, 7, 7)).toEqual([0, 0, 0, 255]);
  });

  it('engine R56 no image anywhere is all opaque black (the start of a model with no albedo)', () => {
    const start = buildAlbedoStart({ geometry: quad(), materialOfTriangle: Uint32Array.from([0, 0]), images: [null], sizePx: SIZE });
    expect([...start].every((value, k) => (k % 4 === 3 ? value === 255 : value === 0))).toBe(true);
  });

  it('engine R56 the image is sampled by the texel\'s UV (a gradient image reads left to right), bilinear, not nearest', () => {
    const ramp: StartImage = { width: 2, height: 1, data: Uint8ClampedArray.from([0, 0, 0, 255, 255, 255, 255, 255]) };
    const start = buildAlbedoStart({ geometry: quad(), materialOfTriangle: Uint32Array.from([0, 0]), images: [ramp], sizePx: SIZE });
    const row = [0, 1, 2, 3, 4, 5, 6, 7].map((x) => pixel(start, x, 3)[0]!);
    for (let x = 1; x < SIZE; x += 1) expect(row[x]!).toBeGreaterThanOrEqual(row[x - 1]!);
    expect(row[0]).toBeLessThan(row[7]!);
    expect(new Set(row).size).toBeGreaterThan(2);
  });

  it('engine R56 the gutter (under no triangle) is opaque black, so the start is opaque everywhere', () => {
    const half = new BufferGeometry();
    half.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    half.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 0.5, 0, 0, 0.5]), 2));
    half.setIndex(new BufferAttribute(Uint32Array.from([0, 1, 2]), 1));
    const start = buildAlbedoStart({ geometry: half, materialOfTriangle: Uint32Array.from([0]), images: [solid(9, 9, 9)], sizePx: SIZE });
    expect(pixel(start, 7, 7)).toEqual([0, 0, 0, 255]);
    for (let t = 0; t < SIZE * SIZE; t += 1) expect(start[t * 4 + 3]).toBe(255);
  });
});

describe('buildAlbedoStart with a flat colour for a material with no image (mask-mode R14)', () => {
  it('mask-mode R14 a material with no image shows its flat colour under its triangles; the gutter stays opaque black', () => {
    const start = buildAlbedoStart({ geometry: quad(), materialOfTriangle: Uint32Array.from([0, 1]), images: [solid(200, 0, 0), null], sizePx: SIZE, flatColours: [[1, 2, 3], [40, 40, 40]] });
    expect(pixel(start, 0, 0)).toEqual([200, 0, 0, 255]);
    expect(pixel(start, 7, 7)).toEqual([40, 40, 40, 255]);
  });
});

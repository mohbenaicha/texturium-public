import { BoxGeometry, BufferAttribute, BufferGeometry, Int16BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { makeEditableMesh } from '../../../src/meshEdit/model/editableMesh';
import { buildWeldTopology } from '../../../src/meshEdit/model/buildWeldTopology';
import { labelElements } from '../../../src/meshEdit/model/labelElements';

// A quad as two triangles whose shared corners are separate vertices (a UV seam stores them split): 6 vertices, 4 positions.
const SEAM_QUAD = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0, /* second triangle */ 1, 0, 0, 1, 1, 0, 0, 1, 0]);

function cube(offsetX: number): { positions: number[]; index: number[] } {
  const box = new BoxGeometry(1, 1, 1).toNonIndexed();
  const positions = Array.from(box.getAttribute('position').array as Float32Array, (v, i) => (i % 3 === 0 ? v + offsetX : v));
  return { positions, index: positions.map((_, i) => i).filter((i) => i % 3 === 0).map((i) => i / 3) };
}

describe('weld topology and elements', () => {
  it('spec intro: vertices at the same position share a weld id', () => {
    const weld = buildWeldTopology(SEAM_QUAD, 1);
    expect(weld[1]).toBe(weld[3]);
    expect(weld[2]).toBe(weld[5]);
    expect(new Set(weld).size).toBe(4);
  });

  it('spec intro: a quad split along a seam is one element', () => {
    const weld = buildWeldTopology(SEAM_QUAD, 1);
    const elements = labelElements(Uint32Array.from([0, 1, 2, 3, 4, 5]), weld);
    expect(elements.count).toBe(1);
    expect([...elements.ofTriangle]).toEqual([0, 0]);
    expect([...elements.ofVertex]).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('spec intro: two separate cubes are two elements, numbered by their first triangle', () => {
    const a = cube(0);
    const b = cube(5);
    const positions = Float32Array.from([...a.positions, ...b.positions]);
    const count = a.positions.length / 3;
    const index = Uint32Array.from([...a.index.flatMap((t) => [t * 3, t * 3 + 1, t * 3 + 2]), ...b.index.flatMap((t) => [count + t * 3, count + t * 3 + 1, count + t * 3 + 2])]);
    const elements = labelElements(index, buildWeldTopology(positions, 5));
    expect(elements.count).toBe(2);
    expect(elements.ofTriangle[0]).toBe(0);
    expect(elements.ofTriangle[a.index.length]).toBe(1);
  });

  it('spec intro: a vertex no triangle uses belongs to no element', () => {
    const positions = Float32Array.from([...SEAM_QUAD, 9, 9, 9]);
    const elements = labelElements(Uint32Array.from([0, 1, 2, 3, 4, 5]), buildWeldTopology(positions, 1));
    expect(elements.ofVertex[6]).toBe(-1);
  });

  it('spec intro: positions closer than 1e-5 of the radius weld, farther ones do not', () => {
    const positions = Float32Array.from([0, 0, 0, 5e-6, 0, 0, 3e-5, 0, 0]);
    const weld = buildWeldTopology(positions, 1);
    expect(weld[0]).toBe(weld[1]);
    expect(weld[2]).not.toBe(weld[0]);
  });
});

describe('makeEditableMesh', () => {
  it('R18 R21 carries every attribute as plain Float32, decoding normalized integers', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
    geometry.setAttribute('normal', new Int16BufferAttribute([0, 0, 32767, 0, 0, 32767, 0, 0, 32767], 3, true));
    geometry.setAttribute('uv', new BufferAttribute(Float32Array.from([0, 0, 1, 0, 0, 1]), 2));
    geometry.setAttribute('uv1', new BufferAttribute(Float32Array.from([0, 0, 1, 0, 0, 1]), 2));
    const mesh = makeEditableMesh(geometry, 3, undefined, 1);
    expect([...mesh.attributes.keys()].sort()).toEqual(['normal', 'position', 'uv', 'uv1']);
    expect(mesh.attributes.get('normal')!.array).toBeInstanceOf(Float32Array);
    expect(mesh.attributes.get('normal')!.array[2]).toBeCloseTo(1, 4);
    expect(mesh.meshOrdinal).toBe(3);
  });

  it('R10 gives a non-indexed geometry a sequential index, no hidden triangles, and its own arrays', () => {
    const geometry = new BufferGeometry();
    const source = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    geometry.setAttribute('position', new BufferAttribute(source, 3));
    const mesh = makeEditableMesh(geometry, 0, undefined, 1);
    expect([...mesh.index]).toEqual([0, 1, 2]);
    expect([...mesh.hidden]).toEqual([0]);
    mesh.attributes.get('position')!.array[0] = 42;
    expect(source[0]).toBe(0);
  });

  it('R10 takes the stored hidden flags', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(SEAM_QUAD.slice(), 3));
    const mesh = makeEditableMesh(geometry, 0, Uint8Array.from([0, 1]), 1);
    expect([...mesh.hidden]).toEqual([0, 1]);
    expect(mesh.elementCount).toBe(1);
  });
});

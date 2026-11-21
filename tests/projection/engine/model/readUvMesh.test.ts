import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { readUvMesh } from '../../../../src/projection/engine/model/readUvMesh';
import type { LoadedModel } from '../../../../src/projection/engine/model/modelTypes';

function modelOf(geometry: BufferGeometry, uvSource: 'file' | 'generated' | 'none' = 'file'): LoadedModel {
  return { geometry, meshRecord: { id: 'm', name: 'm', vertexCount: geometry.getAttribute('position').count, triangleCount: 1, uvSource }, bounds: { center: { x: 0, y: 0, z: 0 } as never, radius: 1 } };
}

function triangle(withIndex: boolean, withUv = true): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3));
  if (withUv) geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0.1, 0.2, 0.3, 0.4, 0.5, 0.6]), 2));
  if (withIndex) geometry.setIndex(new BufferAttribute(new Uint32Array([0, 1, 2]), 1));
  return geometry;
}

describe('readUvMesh', () => {
  it('normal-map R7 returns plain copies of the positions, uvs and indices', () => {
    const geometry = triangle(true);
    const mesh = readUvMesh(modelOf(geometry));
    if (mesh === null) throw new Error('expected a mesh');
    expect(Array.from(mesh.positions)).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 0]);
    expect(Array.from(mesh.indices)).toEqual([0, 1, 2]);
    expect(mesh.uvs[0]).toBeCloseTo(0.1);
    mesh.positions[0] = 99; // a copy: the engine's own geometry is not touched
    expect(geometry.getAttribute('position').getX(0)).toBe(0);
  });

  it('normal-map R7 a model without an index reads as consecutive triangles', () => {
    expect(Array.from(readUvMesh(modelOf(triangle(false)))!.indices)).toEqual([0, 1, 2]);
  });

  it('normal-map R7 a model without UVs gives null', () => {
    expect(readUvMesh(modelOf(triangle(true, false), 'none'))).toBeNull();
  });
});

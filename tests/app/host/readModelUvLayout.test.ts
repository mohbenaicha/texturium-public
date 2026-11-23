import { BufferAttribute, BufferGeometry, type Material } from 'three';
import { describe, expect, it } from 'vitest';
import { readModelUvLayout } from '../../../src/app/host/readModelUvLayout';

// A mesh of `triangles` triangles in UV (each its own three vertices), with optional material groups.
function meshOf(triangles: number, material: Material | Material[], groups: { start: number; count: number; materialIndex: number }[] = []) {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(triangles * 9), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(triangles * 6).map((_, k) => k / (triangles * 6)), 2));
  geometry.setIndex(new BufferAttribute(Uint32Array.from({ length: triangles * 3 }, (_, k) => k), 1));
  for (const group of groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  return { sourceMaterial: material, full: geometry };
}
const material = (name: string): Material => ({ name }) as unknown as Material;

describe('readModelUvLayout (engine R56, mesh edit R30, textures R24)', () => {
  it('engine R56 a mesh with one material gives that material\'s index to every triangle', () => {
    const [a, b] = [material('a'), material('b')];
    const layout = readModelUvLayout({ meshes: [{ ...meshOf(2, b), hidden: undefined }], sourceMaterials: [a, b] });
    expect([...layout.materialOfTriangle]).toEqual([1, 1]);
    expect(layout.geometry.index!.count).toBe(6);
    expect(layout.hiddenFlags).toBeNull();
  });

  it('engine R56 groups of a multi-material mesh pick the material per triangle', () => {
    const [a, b] = [material('a'), material('b')];
    const layout = readModelUvLayout({ meshes: [{ ...meshOf(3, [a, b], [{ start: 0, count: 3, materialIndex: 1 }, { start: 3, count: 6, materialIndex: 0 }]), hidden: undefined }], sourceMaterials: [a, b] });
    expect([...layout.materialOfTriangle]).toEqual([1, 0, 0]);
  });

  it('engine R56 the meshes are laid one after the other with their indices shifted, and the hidden flags follow', () => {
    const [a, b] = [material('a'), material('b')];
    const first = { ...meshOf(1, a), hidden: undefined };
    const second = { ...meshOf(2, b), hidden: Uint8Array.from([0, 1]) };
    const layout = readModelUvLayout({ meshes: [first, second], sourceMaterials: [a, b] });
    expect(layout.geometry.getAttribute('uv').count).toBe(9);
    expect([...layout.geometry.index!.array]).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect([...layout.materialOfTriangle]).toEqual([0, 1, 1]);
    expect([...layout.hiddenFlags!]).toEqual([0, 0, 1]);
  });

  it('engine R56 a material that is not among the source materials counts as the first one', () => {
    const layout = readModelUvLayout({ meshes: [{ ...meshOf(1, material('x')), hidden: undefined }], sourceMaterials: [material('a')] });
    expect([...layout.materialOfTriangle]).toEqual([0]);
  });
});

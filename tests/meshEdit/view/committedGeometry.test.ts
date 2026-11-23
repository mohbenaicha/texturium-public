import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { committedGeometry } from '../../../src/meshEdit/view/committedGeometry';
import { createEditSession } from '../../../src/meshEdit/view/editCommands';
import type { ModelAsset } from '../../../src/viewport/loadModelAsset';

// Two separate quads (two elements, four triangles) in one mesh.
function twoQuadAsset(): ModelAsset {
  const geometry = new BufferGeometry();
  const quad = (x: number): number[] => [x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0];
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([...quad(0), ...quad(5)]), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(24).fill(0).map((_, i) => (i % 3 === 2 ? 1 : 0)), 3));
  geometry.setIndex(new BufferAttribute(Uint32Array.from([0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6]), 1));
  const mesh = new Mesh(geometry, new MeshStandardMaterial());
  const root = new Group();
  root.add(mesh);
  root.updateMatrixWorld(true);
  return { root, meshes: [{ mesh, ordinal: 0, sourceMaterial: mesh.material, full: geometry, hidden: undefined }], textures: [], materials: [], sourceMaterials: [], bounds: { center: new Vector3(), radius: 6 }, dispose: () => undefined };
}

function open() {
  const created = createEditSession(twoQuadAsset(), { onChange: vi.fn() });
  if (!created.ok) throw new Error('refused');
  return created.value;
}

describe('committedGeometry (mesh edit R25: what the viewport takes over after Apply)', () => {
  it('mesh edit R25 an untouched session gives each mesh its ordinal, every triangle and no hidden flags', () => {
    const [mesh] = committedGeometry(open().meshes());
    expect(mesh!.ordinal).toBe(0);
    expect(mesh!.full.index!.count).toBe(12);
    expect(mesh!.full.getAttribute('position').count).toBe(8);
    expect(mesh!.hidden).toBeUndefined();
  });

  it('mesh edit R25 a moved element is in the geometry', () => {
    const session = open();
    session.select('replace', [2]);
    session.beginTransform();
    session.previewTransform(new Matrix4().makeTranslation(0, 3, 0));
    session.commitTransform();

    const [mesh] = committedGeometry(session.meshes());

    const y = Array.from(mesh!.full.getAttribute('position').array).filter((_, i) => i % 3 === 1);
    expect(y.slice(0, 4)).toEqual([0, 0, 1, 1]); // element 1 stayed
    expect(y.slice(4)).toEqual([3, 3, 4, 4]); // element 2 moved up by 3
  });

  it('mesh edit R25 hidden elements keep their triangles in the full geometry and are flagged', () => {
    const session = open();
    session.hide([1]);

    const [mesh] = committedGeometry(session.meshes());

    expect(mesh!.full.index!.count).toBe(12); // the hidden triangles are still there, flagged
    expect(mesh!.hidden).toBeDefined();
    expect(Array.from(mesh!.hidden!).reduce((sum, flag) => sum + flag, 0)).toBe(2);
  });

  it('mesh edit R25 the geometry survives ending the session', () => {
    const session = open();
    session.hide([1]);
    const meshes = committedGeometry(session.meshes());
    const positions = Array.from(meshes[0]!.full.getAttribute('position').array);

    session.dispose();

    expect(Array.from(meshes[0]!.full.getAttribute('position').array)).toEqual(positions);
    expect(meshes[0]!.full.index!.count).toBe(12);
  });
});

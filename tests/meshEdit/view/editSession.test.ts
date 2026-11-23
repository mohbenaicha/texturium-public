import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, Scene, SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { readHiddenMarks } from '../../../src/hiddenMarks';
import { checkEditable, MAX_EDITABLE_TRIANGLES } from '../../../src/meshEdit/view/sessionState';
import { createEditSession } from '../../../src/meshEdit/view/editCommands';
import type { ModelAsset } from '../../../src/viewport/loadModelAsset';

// A quad of two triangles from x to x + 1; vertices 0..3 = (x,0) (x+1,0) (x+1,1) (x,1).
function quad(x: number, uLeft = 0, uRight = 1): { positions: number[]; uvs: number[]; normals: number[]; indices: number[] } {
  return {
    positions: [x, 0, 0, x + 1, 0, 0, x + 1, 1, 0, x, 1, 0],
    uvs: [uLeft, 0, uRight, 0, uRight, 1, uLeft, 1],
    normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    indices: [0, 2, 1, 0, 3, 2].map((i) => i),
  };
}

function geometryOfQuads(quads: ReturnType<typeof quad>[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.positions)), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.normals)), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(quads.flatMap((q) => q.uvs)), 2));
  geometry.setIndex(new BufferAttribute(Uint32Array.from(quads.flatMap((q, i) => q.indices.map((n) => n + i * 4))), 1));
  return geometry;
}

// Mesh 0 holds two islands (global elements 1 and 2); mesh 1 (element 3) sits on a node 10 up.
function threeElementAsset(): ModelAsset {
  const first = new Mesh(geometryOfQuads([quad(0), quad(5)]), new MeshStandardMaterial());
  const second = new Mesh(geometryOfQuads([quad(0)]), new MeshStandardMaterial());
  second.position.set(0, 10, 0);
  return assetOf([first, second]);
}

function assetOf(meshes: Mesh[]): ModelAsset {
  const root = new Group();
  meshes.forEach((mesh) => root.add(mesh));
  root.updateMatrixWorld(true);
  return {
    root,
    meshes: meshes.map((mesh, ordinal) => ({ mesh, ordinal, sourceMaterial: mesh.material, full: mesh.geometry, hidden: undefined })),
    textures: [],
    materials: [],
    sourceMaterials: [],
    bounds: { center: new Vector3(), radius: 10 },
    dispose: () => undefined,
  };
}

function open(asset = threeElementAsset()) {
  const onChange = vi.fn();
  const created = createEditSession(asset, { onChange });
  if (!created.ok) throw new Error(`refused: ${created.reason}`);
  return { session: created.value, asset, onChange };
}

const positionsOf = (mesh: Mesh): number[] => [...(mesh.geometry.getAttribute('position').array as Float32Array)];
const translation = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z);

describe('R1 who can be edited', () => {
  it('R1 a plain model is accepted', () => {
    expect(checkEditable(threeElementAsset())).toBeNull();
  });

  it('R1 a skinned mesh is refused', () => {
    const skinned = new SkinnedMesh(geometryOfQuads([quad(0)]), new MeshStandardMaterial());
    expect(checkEditable(assetOf([skinned]))).toBe('skinned');
    expect(createEditSession(assetOf([skinned]), { onChange: () => undefined })).toEqual({ ok: false, reason: 'skinned' });
  });

  it('R1 morph targets are refused', () => {
    const geometry = geometryOfQuads([quad(0)]);
    geometry.morphAttributes['position'] = [new BufferAttribute(new Float32Array(12), 3)];
    expect(checkEditable(assetOf([new Mesh(geometry, new MeshStandardMaterial())]))).toBe('morph');
  });

  it('R1 a model over the triangle limit is refused', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    geometry.setIndex(new BufferAttribute(new Uint32Array((MAX_EDITABLE_TRIANGLES + 1) * 3), 1));
    expect(checkEditable(assetOf([new Mesh(geometry, new MeshStandardMaterial())]))).toBe('too-large');
  });

  it('R1 a model without a mesh is refused', () => {
    expect(checkEditable(assetOf([]))).toBe('no-mesh');
  });
});

describe('R5 a fresh session', () => {
  it('R5 starts with nothing selected, nothing to undo and no changes', () => {
    const { session } = open();
    expect(session.selection().size).toBe(0);
    expect(session.canUndo()).toBe(false);
    expect(session.canRedo()).toBe(false);
    expect(session.hasChanges()).toBe(false);
  });

  it('R5 numbers the elements across meshes, starting at 1', () => {
    const { session } = open();
    expect(session.elementCount()).toBe(3);
  });

  it('R5 disposing gives the shown meshes their own geometry back', () => {
    const asset = threeElementAsset();
    const before = asset.meshes.map((record) => record.mesh.geometry);
    const { session } = open(asset);
    expect(asset.meshes[0]!.mesh.geometry).not.toBe(before[0]);
    session.dispose();
    expect(asset.meshes.map((record) => record.mesh.geometry)).toEqual(before);
  });
});

describe('R6 selecting elements', () => {
  it('R6 replace, add, remove and toggle change the selection and tell the listener', () => {
    const { session, onChange } = open();
    session.select('replace', [1]);
    session.select('add', [3]);
    expect([...session.selection()].sort()).toEqual([1, 3]);
    session.select('remove', [1]);
    session.select('toggle', [2]);
    expect([...session.selection()].sort()).toEqual([2, 3]);
    expect(onChange).toHaveBeenCalledTimes(4);
  });

  it('R6 an id that is not an element is ignored', () => {
    const { session } = open();
    session.select('replace', [0, 99, -1]);
    expect(session.selection().size).toBe(0);
  });

  it('R9 clearing the selection empties it', () => {
    const { session } = open();
    session.select('replace', [1, 2]);
    session.select('replace', []);
    expect(session.selection().size).toBe(0);
  });
});

describe('R10 hide and show', () => {
  it('R10 hide takes the element out of the drawn index and into the hidden geometry', () => {
    const { session, asset } = open();
    session.hide([1]);
    const first = asset.meshes[0]!.mesh.geometry;
    expect(first.index!.count).toBe(6); // 12 minus the two triangles of element 1
    expect(session.hiddenGeometries()[0]!.index!.count).toBe(6);
    expect(session.isHidden(1)).toBe(true);
    expect(session.isHidden(2)).toBe(false);
  });

  it('R10 a hidden element cannot be selected and leaves the selection when hidden', () => {
    const { session } = open();
    session.select('replace', [1, 2]);
    session.hide([1]);
    expect([...session.selection()]).toEqual([2]);
    session.select('add', [1]);
    expect([...session.selection()]).toEqual([2]);
  });

  it('R10 toggling a hidden element shows it again', () => {
    const { session } = open();
    session.hide([2]);
    session.toggleHidden(2);
    expect(session.isHidden(2)).toBe(false);
  });

  it('R10 toggling an element of the selection hides the whole selection in one step', () => {
    const { session } = open();
    session.select('replace', [1, 3]);
    session.toggleHidden(3);
    expect(session.isHidden(1)).toBe(true);
    expect(session.isHidden(3)).toBe(true);
    session.undo();
    expect(session.isHidden(1)).toBe(false);
    expect(session.isHidden(3)).toBe(false);
  });

  it('R10 toggling an element outside the selection hides only that element', () => {
    const { session } = open();
    session.select('replace', [1]);
    session.toggleHidden(2);
    expect(session.isHidden(2)).toBe(true);
    expect(session.isHidden(1)).toBe(false);
  });

  it('R10 show all brings every hidden element back as one step', () => {
    const { session } = open();
    session.hide([1]);
    session.hide([3]);
    session.showAll();
    expect([1, 2, 3].some((id) => session.isHidden(id))).toBe(false);
    session.undo();
    expect(session.isHidden(1)).toBe(true);
    expect(session.isHidden(3)).toBe(true);
  });

  it('R10 hiding nothing new records no step', () => {
    const { session } = open();
    session.showAll();
    session.hide([]);
    expect(session.canUndo()).toBe(false);
  });
});

describe('R17 R18 transforms', () => {
  it('R17 the pivot is the centre of the selected vertices in world space', () => {
    const { session } = open();
    session.select('replace', [3]);
    expect(session.pivot()!.toArray()).toEqual([0.5, 10.5, 0]);
    session.select('replace', [1, 2]);
    expect(session.pivot()!.toArray()).toEqual([3, 0.5, 0]);
  });

  it('R17 with nothing selected there is no pivot', () => {
    expect(open().session.pivot()).toBeNull();
  });

  it('R18 a preview moves only the selected element and leaves UVs, normals and the index alone', () => {
    const { session, asset } = open();
    const mesh = asset.meshes[0]!.mesh;
    const uvBefore = [...(mesh.geometry.getAttribute('uv').array as Float32Array)];
    const indexBefore = [...(mesh.geometry.index!.array as Uint32Array)];
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(2, 0, 0));
    const moved = positionsOf(mesh);
    expect(moved.slice(0, 3)).toEqual([2, 0, 0]);
    expect(moved.slice(12, 15)).toEqual([5, 0, 0]); // the other island stays
    expect([...(mesh.geometry.getAttribute('uv').array as Float32Array)]).toEqual(uvBefore);
    expect([...(mesh.geometry.index!.array as Uint32Array)]).toEqual(indexBefore);
  });

  it('R18 previews are written from the start, not added up', () => {
    const { session, asset } = open();
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(1, 0, 0));
    session.previewTransform(translation(3, 0, 0));
    expect(positionsOf(asset.meshes[0]!.mesh).slice(0, 3)).toEqual([3, 0, 0]);
  });

  it('R18 a world-space move reaches a mesh on a moved node as the same move in its own space', () => {
    const { session, asset } = open();
    session.select('replace', [3]);
    session.beginTransform();
    session.previewTransform(translation(0, 1, 0));
    session.commitTransform();
    expect(positionsOf(asset.meshes[1]!.mesh).slice(0, 3)).toEqual([0, 1, 0]); // local y 0 -> 1
    expect(session.pivot()!.y).toBeCloseTo(11.5, 5);
  });

  it('R18 a rotation turns the normals of the selected element with it', () => {
    const { session, asset } = open();
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(new Matrix4().makeRotationX(Math.PI / 2));
    const normal = (asset.meshes[0]!.mesh.geometry.getAttribute('normal').array as Float32Array).slice(0, 3);
    expect(normal[2]).toBeCloseTo(0, 5);
    expect(Math.abs(normal[1]!)).toBeCloseTo(1, 5);
  });

  it('R23 commit is one undo step and undo and redo restore and reapply it', () => {
    const { session, asset } = open();
    const mesh = asset.meshes[0]!.mesh;
    const before = positionsOf(mesh);
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(1, 0, 0));
    session.previewTransform(translation(2, 0, 0));
    session.commitTransform();
    const after = positionsOf(mesh);
    expect(session.canUndo()).toBe(true);
    session.undo();
    expect(positionsOf(mesh)).toEqual(before);
    expect(session.canRedo()).toBe(true);
    session.redo();
    expect(positionsOf(mesh)).toEqual(after);
    session.undo();
    expect(session.canUndo()).toBe(false);
  });

  it('R15 cancel puts the selection back exactly and records nothing', () => {
    const { session, asset } = open();
    const before = positionsOf(asset.meshes[0]!.mesh);
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(4, 4, 4));
    session.cancelTransform();
    expect(positionsOf(asset.meshes[0]!.mesh)).toEqual(before);
    expect(session.canUndo()).toBe(false);
  });

  it('R23 a transform that moved nothing records no step', () => {
    const { session } = open();
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(new Matrix4());
    session.commitTransform();
    expect(session.canUndo()).toBe(false);
  });

  it('R14 a transform with nothing selected does nothing', () => {
    const { session } = open();
    session.beginTransform();
    session.previewTransform(translation(1, 1, 1));
    session.commitTransform();
    expect(session.canUndo()).toBe(false);
    expect(session.isTransforming()).toBe(false);
  });

  it('R18 the geometry bounds are refreshed so the moved element is not culled', () => {
    const { session, asset } = open();
    const geometry = asset.meshes[0]!.mesh.geometry;
    geometry.computeBoundingSphere();
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(100, 0, 0));
    session.commitTransform();
    geometry.computeBoundingSphere();
    expect(asset.meshes[0]!.mesh.geometry.boundingSphere!.radius).toBeGreaterThan(40);
  });
});

describe('R19 R20 R22 merge by distance', () => {
  // Two quads 0.0005 apart whose touching edges have different u: they snap together but stay seams.
  function gapAsset(): ModelAsset {
    return assetOf([new Mesh(geometryOfQuads([quad(0, 0, 0.5), { ...quad(1.0005, 0.6, 1) }]), new MeshStandardMaterial())]);
  }

  it('R19 R21 merging closes the gap, leaves every UV as it was and reports what happened', () => {
    const { session, asset } = open(gapAsset());
    const uvPairs = (): string[] => {
      const uv = asset.meshes[0]!.mesh.geometry.getAttribute('uv').array as Float32Array;
      return Array.from({ length: uv.length / 2 }, (_, i) => `${uv[i * 2]},${uv[i * 2 + 1]}`).sort();
    };
    const uvBefore = uvPairs();
    const result = session.merge(0.001);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.report).toMatchObject({ weldedPositions: 4, mergedVertices: 0, keptAsSeams: 2, removedTriangles: 0 });
    expect(uvPairs()).toEqual(uvBefore); // the same UV values, none added or dropped
    const xs = new Set(positionsOf(asset.meshes[0]!.mesh).filter((_, i) => i % 3 === 0).map((x) => x.toFixed(5)));
    expect(xs.has('1.00050')).toBe(false);
    expect(xs.has('1.00025')).toBe(true);
  });

  it('R22 two elements that now touch become one', () => {
    const { session } = open(gapAsset());
    expect(session.elementCount()).toBe(2);
    session.merge(0.001);
    expect(session.elementCount()).toBe(1);
  });

  it('R22 the selection follows the element that absorbed the selected one', () => {
    const { session } = open(gapAsset());
    session.select('replace', [1, 2]);
    session.merge(0.001);
    expect([...session.selection()]).toEqual([1]);
  });

  it('R19 with a selection only the selected elements are merged', () => {
    const { session } = open(gapAsset());
    session.select('replace', [1]);
    const result = session.merge(0.001);
    expect(result.ok && result.report.weldedPositions).toBe(0); // the other quad is out of scope
    expect(session.elementCount()).toBe(2);
  });

  it('R19 a merge that changes nothing records no step', () => {
    const { session } = open(gapAsset());
    session.merge(0.00001);
    expect(session.canUndo()).toBe(false);
  });

  it('R23 undo of a merge brings back the elements and the gap, redo closes it again', () => {
    const { session, asset } = open(gapAsset());
    const before = positionsOf(asset.meshes[0]!.mesh);
    session.merge(0.001);
    const merged = positionsOf(asset.meshes[0]!.mesh);
    session.undo();
    expect(positionsOf(asset.meshes[0]!.mesh)).toEqual(before);
    expect(session.elementCount()).toBe(2);
    session.redo();
    expect(positionsOf(asset.meshes[0]!.mesh)).toEqual(merged);
    expect(session.elementCount()).toBe(1);
  });

  it('R19 a merge that would leave a mesh with no triangles is refused and changes nothing', () => {
    const tiny = new BufferGeometry();
    tiny.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]), 3));
    const { session } = open(assetOf([new Mesh(tiny, new MeshStandardMaterial())]));
    expect(session.merge(1)).toEqual({ ok: false, reason: 'would-empty-mesh' });
    expect(session.canUndo()).toBe(false);
  });

  it('R19 hidden elements are never merged', () => {
    const { session } = open(gapAsset());
    session.hide([2]);
    const result = session.merge(0.001);
    expect(result.ok && result.report.weldedPositions).toBe(0);
  });
});

describe('R23 history across commands', () => {
  it('R23 a new edit after an undo clears what could be redone', () => {
    const { session } = open();
    session.hide([1]);
    session.undo();
    expect(session.canRedo()).toBe(true);
    session.hide([2]);
    expect(session.canRedo()).toBe(false);
  });

  it('R23 undo with a transform running first drops the preview', () => {
    const { session, asset } = open();
    const before = positionsOf(asset.meshes[0]!.mesh);
    session.hide([3]);
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(9, 0, 0));
    session.undo();
    expect(positionsOf(asset.meshes[0]!.mesh)).toEqual(before);
    expect(session.isTransforming()).toBe(false);
  });
});

describe('R24 R27 what changed', () => {
  it('R24 R27 a move changes the shape but not the hidden set', () => {
    const { session } = open();
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(1, 0, 0));
    session.commitTransform();
    expect(session.hasChanges()).toBe(true);
    expect(session.changesShape()).toBe(true);
    expect(session.changesHiddenSet()).toBe(false);
  });

  it('R27 hiding changes the hidden set but not the shape', () => {
    const { session } = open();
    session.hide([1]);
    expect(session.changesHiddenSet()).toBe(true);
    expect(session.changesShape()).toBe(false);
  });

  it('R24 hiding and showing again is no change', () => {
    const { session } = open();
    session.hide([1]);
    session.showAll();
    expect(session.hasChanges()).toBe(false);
  });

  it('R24 undoing every edit is no change', () => {
    const { session } = open();
    session.select('replace', [1]);
    session.beginTransform();
    session.previewTransform(translation(1, 0, 0));
    session.commitTransform();
    session.undo();
    expect(session.hasChanges()).toBe(false);
  });
});

describe('R25 the edited model', () => {
  it('R25 the scene has every triangle, the edited positions and the hidden marks in its extras', () => {
    const { session } = open();
    session.select('replace', [2]);
    session.beginTransform();
    session.previewTransform(translation(0, 3, 0));
    session.commitTransform();
    session.hide([1]);
    const scene = session.buildEditedScene(threeElementAsset());
    expect(scene).toBeInstanceOf(Scene);
    const meshes: Mesh[] = [];
    scene.traverse((object) => {
      if ((object as Mesh).isMesh) meshes.push(object as Mesh);
    });
    expect(meshes).toHaveLength(2);
    expect(meshes[0]!.geometry.index!.count).toBe(12);
    expect(positionsOf(meshes[0]!)[13]).toBe(3); // island 2's first vertex, y
    expect(readHiddenMarks(scene.userData).get(0)).toEqual([[0, 2]]);
  });

  it('R25 a model with nothing hidden carries no marks', () => {
    const { session } = open();
    expect(session.buildEditedScene(threeElementAsset()).userData['meshEdit']).toBeUndefined();
  });

  it('R25 building the scene leaves the shown model alone', () => {
    const { session, asset } = open();
    session.hide([1]);
    const scene = session.buildEditedScene(threeElementAsset());
    expect(scene.children[0]).not.toBe(asset.root.children[0]);
    expect(asset.meshes[0]!.mesh.geometry.index!.count).toBe(6);
  });

  it('R25 the fresh copy of the stored file supplies the node tree and materials', () => {
    const scratch = threeElementAsset();
    scratch.meshes[1]!.mesh.name = 'Lid';
    const { session } = open();
    let found: Mesh | undefined;
    session.buildEditedScene(scratch).traverse((object) => {
      if (object.name === 'Lid') found = object as Mesh;
    });
    expect(found!.position.y).toBe(10);
    expect(found!.material).toBe(scratch.meshes[1]!.mesh.material);
  });

  it('R25 a stored file that does not match the session is refused', () => {
    const { session } = open();
    expect(() => session.buildEditedScene(assetOf([new Mesh(geometryOfQuads([quad(0)]), new MeshStandardMaterial())]))).toThrow(/no longer matches/);
  });
});


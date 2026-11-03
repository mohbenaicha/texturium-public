import { Matrix4, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { computePivot } from '../../../src/meshEdit/model/computePivot';
import { buildElementOffsets, splitElementId } from '../../../src/meshEdit/model/elementIds';
import { withTopology, type EditableMesh } from '../../../src/meshEdit/model/editableMesh';
import { captureStart, restoreStart, selectTargets, transformFromStart } from '../../../src/meshEdit/model/transformElements';

// Two separate triangles: element 0 near the origin, element 1 away at x = 10.
function twoTriangles(): EditableMesh {
  return withTopology({
    meshOrdinal: 0,
    attributes: new Map([
      ['position', { array: Float32Array.from([0, 0, 0, 2, 0, 0, 0, 2, 0, 10, 0, 0, 12, 0, 0, 10, 2, 0]), itemSize: 3 }],
      ['normal', { array: Float32Array.from([1, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1]), itemSize: 3 }],
      ['tangent', { array: Float32Array.from([1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, -1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]), itemSize: 4 }],
      ['uv', { array: Float32Array.from([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]), itemSize: 2 }],
    ]),
    index: Uint32Array.from([0, 1, 2, 3, 4, 5]),
    hidden: new Uint8Array(2),
    radius: 12,
  });
}

const translation = (x: number, y: number, z: number): Matrix4 => new Matrix4().makeTranslation(x, y, z);
const about = (pivot: Vector3, operation: Matrix4): Matrix4 => translation(pivot.x, pivot.y, pivot.z).multiply(operation).multiply(translation(-pivot.x, -pivot.y, -pivot.z));

describe('element ids', () => {
  it('R6 numbers elements globally from 1 (0 is the background) and splits them back', () => {
    const offsets = buildElementOffsets([{ elementCount: 2 }, { elementCount: 3 }]);
    expect(offsets).toEqual([1, 3]);
    expect(splitElementId(4, offsets)).toEqual({ mesh: 1, local: 1 });
    expect(splitElementId(1, offsets)).toEqual({ mesh: 0, local: 0 });
  });
});

describe('R17 pivot', () => {
  it('R17 is the centre of the bounding box of the selected vertices, in world space', () => {
    const mesh = twoTriangles();
    const targets = selectTargets([{ mesh, world: translation(0, 0, 5) }], [new Set([0, 1])]);
    expect(computePivot(targets)!.toArray()).toEqual([6, 1, 5]);
    expect(computePivot(selectTargets([{ mesh, world: new Matrix4() }], [new Set([1])]))!.toArray()).toEqual([11, 1, 0]);
  });

  it('R17 is null for an empty selection', () => {
    expect(computePivot(selectTargets([{ mesh: twoTriangles(), world: new Matrix4() }], [new Set()]))).toBeNull();
  });
});

describe('R18 transform', () => {
  it('R18 moves only the selected elements and leaves UVs, index and the other element alone', () => {
    const mesh = twoTriangles();
    const targets = selectTargets([{ mesh, world: new Matrix4() }], [new Set([0])]);
    const start = captureStart(targets);
    transformFromStart(targets, start, translation(1, 2, 3));
    const position = mesh.attributes.get('position')!.array;
    expect([...position.slice(0, 3)]).toEqual([1, 2, 3]);
    expect([...position.slice(9, 12)]).toEqual([10, 0, 0]);
    expect([...mesh.attributes.get('uv')!.array]).toEqual([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
    expect([...mesh.index]).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it('R15 a preview is written from the start copy, so repeated previews are not cumulative', () => {
    const mesh = twoTriangles();
    const targets = selectTargets([{ mesh, world: new Matrix4() }], [new Set([0])]);
    const start = captureStart(targets);
    transformFromStart(targets, start, translation(5, 0, 0));
    transformFromStart(targets, start, translation(1, 0, 0));
    expect(mesh.attributes.get('position')!.array[0]).toBe(1);
  });

  it('R15 restoring the start copy brings back the exact arrays (cancel)', () => {
    const mesh = twoTriangles();
    const before = {
      position: mesh.attributes.get('position')!.array.slice(),
      normal: mesh.attributes.get('normal')!.array.slice(),
      tangent: mesh.attributes.get('tangent')!.array.slice(),
    };
    const targets = selectTargets([{ mesh, world: new Matrix4() }], [new Set([0, 1])]);
    const start = captureStart(targets);
    transformFromStart(targets, start, about(new Vector3(3, 1, 0), new Matrix4().makeRotationZ(1)));
    restoreStart(targets, start);
    expect(mesh.attributes.get('position')!.array).toEqual(before.position);
    expect(mesh.attributes.get('normal')!.array).toEqual(before.normal);
    expect(mesh.attributes.get('tangent')!.array).toEqual(before.tangent);
  });

  it('R18 rotating turns the normals and the tangent directions and keeps the tangent sign', () => {
    const mesh = twoTriangles();
    const targets = selectTargets([{ mesh, world: new Matrix4() }], [new Set([0])]);
    transformFromStart(targets, captureStart(targets), new Matrix4().makeRotationZ(Math.PI / 2));
    const normal = mesh.attributes.get('normal')!.array;
    expect(normal[0]).toBeCloseTo(0, 5);
    expect(normal[1]).toBeCloseTo(1, 5);
    const tangent = mesh.attributes.get('tangent')!.array;
    expect([tangent[0], tangent[1]].map((v) => Math.round(v!))).toEqual([0, 1]);
    expect(tangent[3]).toBe(-1);
    expect(mesh.attributes.get('normal')!.array.slice(9, 12)).toEqual(Float32Array.from([0, 0, 1])); // the other element
  });

  it('R16 scaling about the pivot keeps the pivot in place and keeps normals unit length under a stretch on one axis', () => {
    const mesh = twoTriangles();
    const targets = selectTargets([{ mesh, world: new Matrix4() }], [new Set([0])]);
    const pivot = computePivot(targets)!;
    transformFromStart(targets, captureStart(targets), about(pivot, new Matrix4().makeScale(3, 1, 1)));
    const position = mesh.attributes.get('position')!.array;
    expect(position[3]).toBeCloseTo(4, 5); // vertex 1: 1 unit right of the pivot (x = 1), stretched threefold
    const after = computePivot(targets)!;
    expect(after.x).toBeCloseTo(pivot.x, 5);
    const normal = mesh.attributes.get('normal')!.array;
    expect(Math.hypot(normal[0]!, normal[1]!, normal[2]!)).toBeCloseTo(1, 5);
  });

  it('R18 works in the mesh node space: a mesh under a translated node moves by the world delta', () => {
    const mesh = twoTriangles();
    const targets = selectTargets([{ mesh, world: new Matrix4().compose(new Vector3(100, 0, 0), new Quaternion(), new Vector3(2, 2, 2)) }], [new Set([0])]);
    transformFromStart(targets, captureStart(targets), translation(0, 4, 0)); // 4 units in world = 2 in the node's space
    expect(mesh.attributes.get('position')!.array[1]).toBeCloseTo(2, 5);
  });
});

import { Matrix3, Matrix4 } from 'three';
import type { EditableMesh } from './editableMesh';

/** The vertices of the selected elements of one mesh, and the mesh node's world matrix (R18). */
export interface TransformTarget {
  mesh: EditableMesh;
  world: Matrix4;
  vertices: Int32Array;
}

/** What the selected vertices looked like when the transform began: previews are written from this, never cumulatively. */
export interface StartCopy {
  position: Float32Array[];
  normal: (Float32Array | undefined)[];
  tangent: (Float32Array | undefined)[];
}

const FLOATS = { position: 3, normal: 3, tangent: 4 } as const;

/** `elements[i]` = the selected local element ids of `meshes[i]`; empty targets are left out. */
export function selectTargets(meshes: readonly { mesh: EditableMesh; world: Matrix4 }[], elements: readonly ReadonlySet<number>[]): TransformTarget[] {
  const targets: TransformTarget[] = [];
  meshes.forEach(({ mesh, world }, i) => {
    const wanted = elements[i];
    if (!wanted || wanted.size === 0) return;
    const vertices: number[] = [];
    for (let v = 0; v < mesh.elementOfVertex.length; v += 1) if (wanted.has(mesh.elementOfVertex[v]!)) vertices.push(v);
    if (vertices.length > 0) targets.push({ mesh, world, vertices: Int32Array.from(vertices) });
  });
  return targets;
}

function copyOf(target: TransformTarget, name: keyof typeof FLOATS): Float32Array | undefined {
  const attribute = target.mesh.attributes.get(name);
  if (!attribute) return undefined;
  const size = FLOATS[name];
  const copy = new Float32Array(target.vertices.length * size);
  target.vertices.forEach((v, i) => copy.set(attribute.array.subarray(v * size, v * size + size), i * size));
  return copy;
}

export function captureStart(targets: readonly TransformTarget[]): StartCopy {
  return {
    position: targets.map((target) => copyOf(target, 'position')!),
    normal: targets.map((target) => copyOf(target, 'normal')),
    tangent: targets.map((target) => copyOf(target, 'tangent')),
  };
}

function writeBack(target: TransformTarget, name: keyof typeof FLOATS, values: Float32Array | undefined): void {
  const attribute = target.mesh.attributes.get(name);
  if (!attribute || !values) return;
  const size = FLOATS[name];
  target.vertices.forEach((v, i) => attribute.array.set(values.subarray(i * size, i * size + size), v * size));
}

export function restoreStart(targets: readonly TransformTarget[], start: StartCopy): void {
  targets.forEach((target, i) => {
    writeBack(target, 'position', start.position[i]);
    writeBack(target, 'normal', start.normal[i]);
    writeBack(target, 'tangent', start.tangent[i]);
  });
}

function rotateAndNormalise(source: Float32Array, size: number, matrix: Matrix3): Float32Array {
  const out = new Float32Array(source.length);
  const e = matrix.elements;
  for (let i = 0; i < source.length; i += size) {
    const x = source[i]!;
    const y = source[i + 1]!;
    const z = source[i + 2]!;
    const nx = e[0]! * x + e[3]! * y + e[6]! * z;
    const ny = e[1]! * x + e[4]! * y + e[7]! * z;
    const nz = e[2]! * x + e[5]! * y + e[8]! * z;
    const length = Math.hypot(nx, ny, nz) || 1;
    out[i] = nx / length;
    out[i + 1] = ny / length;
    out[i + 2] = nz / length;
    if (size === 4) out[i + 3] = source[i + 3]!; // a tangent's sign stays
  }
  return out;
}

/** Writes the start copy moved by `delta` (a world-space matrix, already about the pivot) into the selected vertices. */
export function transformFromStart(targets: readonly TransformTarget[], start: StartCopy, delta: Matrix4): void {
  targets.forEach((target, i) => {
    const local = target.world.clone().invert().multiply(delta).multiply(target.world); // the same move in the mesh node's space
    const positions = start.position[i]!.slice();
    const e = local.elements;
    for (let k = 0; k < positions.length; k += 3) {
      const x = positions[k]!;
      const y = positions[k + 1]!;
      const z = positions[k + 2]!;
      positions[k] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!;
      positions[k + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!;
      positions[k + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
    }
    writeBack(target, 'position', positions);
    const normalMatrix = new Matrix3().getNormalMatrix(local);
    const directionMatrix = new Matrix3().setFromMatrix4(local);
    const normals = start.normal[i];
    if (normals) writeBack(target, 'normal', rotateAndNormalise(normals, 3, normalMatrix));
    const tangents = start.tangent[i];
    if (tangents) writeBack(target, 'tangent', rotateAndNormalise(tangents, 4, directionMatrix));
  });
}

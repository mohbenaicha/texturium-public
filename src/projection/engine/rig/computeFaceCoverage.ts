import { Vector3, type BufferGeometry } from 'three';
import { computeViewRay, type ViewRaySource } from './viewProjection';

export interface FaceAreasAndNormals {
  count: number;
  areas: Float32Array;
  normals: Float32Array; // unit face normals, 3 per face
  totalArea: number;
}

// R6: per-triangle area and normal, in index-triple order (the same order the triangle-id render uses).
export function computeFaceAreasAndNormals(geometry: BufferGeometry): FaceAreasAndNormals {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const count = (index ? index.count : position.count) / 3;
  const areas = new Float32Array(count);
  const normals = new Float32Array(count * 3);
  const corner = (face: number, k: number): number => (index ? index.getX(face * 3 + k) : face * 3 + k);
  let totalArea = 0;
  for (let face = 0; face < count; face += 1) {
    const a = corner(face, 0);
    const b = corner(face, 1);
    const c = corner(face, 2);
    const abx = position.getX(b) - position.getX(a);
    const aby = position.getY(b) - position.getY(a);
    const abz = position.getZ(b) - position.getZ(a);
    const acx = position.getX(c) - position.getX(a);
    const acy = position.getY(c) - position.getY(a);
    const acz = position.getZ(c) - position.getZ(a);
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    const crossLength = Math.hypot(nx, ny, nz);
    const length = crossLength || 1; // a degenerate triangle keeps a zero normal and gets zero area
    areas[face] = crossLength / 2;
    totalArea += crossLength / 2;
    normals[face * 3] = nx / length;
    normals[face * 3 + 1] = ny / length;
    normals[face * 3 + 2] = nz / length;
  }
  return { count, areas, normals, totalArea };
}

// R56: the mean of each triangle's corners, 3 per face, in the same face order.
export function computeFaceCentres(geometry: BufferGeometry): Float32Array {
  const position = geometry.getAttribute('position');
  const index = geometry.index;
  const count = (index ? index.count : position.count) / 3;
  const centres = new Float32Array(count * 3);
  for (let face = 0; face < count; face += 1) {
    for (let k = 0; k < 3; k += 1) {
      const corner = index ? index.getX(face * 3 + k) : face * 3 + k;
      centres[face * 3] = centres[face * 3]! + position.getX(corner) / 3;
      centres[face * 3 + 1] = centres[face * 3 + 1]! + position.getY(corner) / 3;
      centres[face * 3 + 2] = centres[face * 3 + 2]! + position.getZ(corner) / 3;
    }
  }
  return centres;
}

// Share of the total surface area (percent, 2 decimals) touched by any flag set in sets[from, to).
export function computeUnionAreaPct(sets: Uint8Array[], faceAreas: Float32Array, from = 0, to = sets.length): number {
  const union = new Uint8Array(faceAreas.length);
  let covered = 0;
  let total = 0;
  for (let face = 0; face < faceAreas.length; face += 1) total += faceAreas[face]!;
  for (let i = from; i < to; i += 1) {
    const flags = sets[i]!;
    for (let face = 0; face < faceAreas.length; face += 1) {
      if (flags[face] === 1 && union[face] === 0) {
        union[face] = 1;
        covered += faceAreas[face]!;
      }
    }
  }
  return total > 0 ? Math.round((10000 * covered) / total) / 100 : 0;
}

// bas-relief R7: the same rule where the rays are not parallel, so each face is tested against the ray at its centre.
export function keepFacesFacingRays(visible: Uint8Array, normals: Float32Array, faceCentres: Float32Array, view: ViewRaySource, cutoffDegrees: number): Uint8Array {
  const cutoffCosine = Math.cos((cutoffDegrees * Math.PI) / 180);
  const covered = new Uint8Array(visible.length);
  const centre = new Vector3();
  const ray = new Vector3();
  for (let face = 0; face < visible.length; face += 1) {
    if (visible[face] === 0) continue;
    computeViewRay(view, centre.fromArray(faceCentres, face * 3), ray);
    const facing = -(normals[face * 3]! * ray.x + normals[face * 3 + 1]! * ray.y + normals[face * 3 + 2]! * ray.z);
    if (facing > cutoffCosine) covered[face] = 1;
  }
  return covered;
}

// R6: a visible face counts as covered only if it faces the camera within cutoffDegrees.
// directionToCamera is the unit vector from the model toward the camera. Returns a new flag array.
export function keepFacesWithinCutoff(
  visible: Uint8Array,
  normals: Float32Array,
  directionToCamera: Vector3,
  cutoffDegrees: number,
): Uint8Array {
  const cutoffCosine = Math.cos((cutoffDegrees * Math.PI) / 180);
  const covered = new Uint8Array(visible.length);
  for (let face = 0; face < visible.length; face += 1) {
    if (visible[face] === 0) continue;
    const facing =
      normals[face * 3]! * directionToCamera.x +
      normals[face * 3 + 1]! * directionToCamera.y +
      normals[face * 3 + 2]! * directionToCamera.z;
    if (facing > cutoffCosine) covered[face] = 1;
  }
  return covered;
}

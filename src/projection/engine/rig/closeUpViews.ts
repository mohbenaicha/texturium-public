import { Vector3 } from 'three';
import { createCandidate } from './buildCandidates';
import type { DirectionSeenFaces } from './pickCloseUps';
import { FACING_CUTOFF_DEGREES, type CandidateCamera } from './rigTypes';
import { computeLateralScaleAtDepth } from './viewProjection';

const RADIANS_TO_DEGREES = 180 / Math.PI;

// R56: unit vectors spread evenly over the sphere (Fibonacci spiral), as directions from the model toward the camera.
export function listViewDirections(count: number): Vector3[] {
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  return Array.from({ length: count }, (_, i) => {
    const y = 1 - (2 * (i + 0.5)) / count;
    const ring = Math.sqrt(1 - y * y);
    return new Vector3(Math.cos(i * goldenAngle) * ring, y, Math.sin(i * goldenAngle) * ring);
  });
}

// R56: the whole-model candidate for a direction, with a smaller square window centred (centreU along right, centreV along up) away from the model's centre.
export function buildCloseUpCamera(bounds: { center: Vector3; radius: number }, direction: Vector3, centreU: number, centreV: number, halfRatio: number, name: string): CandidateCamera {
  const azimuthDeg = Math.atan2(direction.x, direction.z) * RADIANS_TO_DEGREES;
  const elevationDeg = Math.asin(Math.max(-1, Math.min(1, direction.y))) * RADIANS_TO_DEGREES;
  const whole = createCandidate(bounds.center, bounds.radius, azimuthDeg, elevationDeg, name);
  const shift = whole.right.clone().multiplyScalar(centreU).addScaledVector(whole.up, centreV);
  return { ...whole, position: whole.position.clone().add(shift), target: whole.target.clone().add(shift), half: whole.half * halfRatio };
}

// R56: the faces a camera sees (flag 1) that are not covered yet, with the offset of their centres from the axis, measured from
// the model's centre. A relief camera also gets what its windows need to follow their own rays (bas-relief R8).
export function projectSeenFaces(seen: Uint8Array, covered: Uint8Array, faceCentres: Float32Array, camera: CandidateCamera, modelCentre: Vector3, faceNormals: Float32Array): DirectionSeenFaces {
  const faces: number[] = [];
  const u: number[] = [];
  const v: number[] = [];
  const inverseScale: number[] = [];
  const offset = new Vector3();
  const forward = camera.direction.clone().negate();
  const { relief } = camera;
  for (let face = 0; face < seen.length; face += 1) {
    if (seen[face] === 0 || covered[face] === 1) continue;
    offset.fromArray(faceCentres, face * 3).sub(modelCentre);
    faces.push(face);
    u.push(offset.dot(camera.right));
    v.push(offset.dot(camera.up));
    if (relief) inverseScale.push(1 / computeLateralScaleAtDepth(relief, offset.fromArray(faceCentres, face * 3).sub(camera.position).dot(forward)));
  }
  const onPlane = { faces: Int32Array.from(faces), u: Float32Array.from(u), v: Float32Array.from(v) };
  if (!relief) return onPlane;
  const cutoffCosine = Math.cos((FACING_CUTOFF_DEGREES * Math.PI) / 180);
  return { ...onPlane, rays: { inverseScale: Float32Array.from(inverseScale), faceNormals, right: camera.right, up: camera.up, forward, shrinkPerUnit: relief.shrinkPerUnit, cutoffCosine } };
}

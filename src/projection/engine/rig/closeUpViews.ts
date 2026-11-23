import { Vector3 } from 'three';
import { createCandidate } from './buildCandidates';
import type { DirectionSeenFaces } from './pickCloseUps';
import type { CandidateCamera } from './rigTypes';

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

// R56: the faces a camera sees (flag 1) that are not covered yet, with the place of their centres on its image plane, measured from the model's centre.
export function projectSeenFaces(seen: Uint8Array, covered: Uint8Array, faceCentres: Float32Array, camera: CandidateCamera, modelCentre: Vector3): DirectionSeenFaces {
  const faces: number[] = [];
  const u: number[] = [];
  const v: number[] = [];
  const offset = new Vector3();
  for (let face = 0; face < seen.length; face += 1) {
    if (seen[face] === 0 || covered[face] === 1) continue;
    offset.fromArray(faceCentres, face * 3).sub(modelCentre);
    faces.push(face);
    u.push(offset.dot(camera.right));
    v.push(offset.dot(camera.up));
  }
  return { faces: Int32Array.from(faces), u: Float32Array.from(u), v: Float32Array.from(v) };
}

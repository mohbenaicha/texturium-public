import { Matrix4, OrthographicCamera, Quaternion } from 'three';
import type { CandidateCamera } from './rigTypes';

// Builds the three.js camera for a candidate: square orthographic frustum, looking along -direction.
export function toOrthographicCamera(candidate: CandidateCamera): OrthographicCamera {
  const camera = new OrthographicCamera(-candidate.half, candidate.half, candidate.half, -candidate.half, candidate.near, candidate.far);
  camera.position.copy(candidate.position);
  camera.quaternion.copy(new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(candidate.right, candidate.up, candidate.direction)));
  camera.updateMatrixWorld(true);
  return camera;
}

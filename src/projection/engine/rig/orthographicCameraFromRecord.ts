import { OrthographicCamera, Vector3 } from 'three';
import type { RigCameraRecord } from './rigTypes';

// Rebuilds the three.js camera of a stored camera record (same up-vector rule as buildCandidates).
export function orthographicCameraFromRecord(record: RigCameraRecord): OrthographicCamera {
  const { left, right, top, bottom, near, far } = record.frustum;
  const camera = new OrthographicCamera(left, right, top, bottom, near, far);
  camera.up.set(0, Math.abs(record.elevationDeg) > 80 ? 0 : 1, Math.abs(record.elevationDeg) > 80 ? (record.elevationDeg > 0 ? -1 : 1) : 0);
  camera.position.fromArray(record.position);
  camera.lookAt(new Vector3().fromArray(record.target));
  camera.updateMatrixWorld(true);
  return camera;
}

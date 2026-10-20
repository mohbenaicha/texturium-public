import { OrthographicCamera, Vector3 } from 'three';
import type { FractionRect } from '../capture/layout/layoutTypes';
import type { RigCameraRecord } from './rigTypes';

// Rebuilds the three.js camera of a stored camera record (same up-vector rule as buildCandidates). With a window (fractions of
// the square frustum, origin top-left) the camera sees only that part of the square, at the same scale.
export function orthographicCameraFromRecord(record: RigCameraRecord, window?: FractionRect): OrthographicCamera {
  const { left, right, top, bottom, near, far } = record.frustum;
  const width = right - left;
  const height = top - bottom;
  const view = window ?? { x: 0, y: 0, w: 1, h: 1 };
  const camera = new OrthographicCamera(
    left + view.x * width,
    left + (view.x + view.w) * width,
    top - view.y * height,
    top - (view.y + view.h) * height,
    near,
    far,
  );
  camera.up.set(0, Math.abs(record.elevationDeg) > 80 ? 0 : 1, Math.abs(record.elevationDeg) > 80 ? (record.elevationDeg > 0 ? -1 : 1) : 0);
  camera.position.fromArray(record.position);
  camera.lookAt(new Vector3().fromArray(record.target));
  camera.updateMatrixWorld(true);
  return camera;
}

import { Vector3, type OrthographicCamera } from 'three';
import type { MarkedView } from '../../../viewMarks';
import type { RigCameraRecord } from '../rig/rigTypes';
import { createViewCamera, readViewBasis } from '../rig/viewProjection';
import type { TilePlacement } from './layout/layoutTypes';

const AXIS_COSINE = Math.cos(Math.PI / 180);
const liesAlongAxis = (direction: Vector3): boolean => Math.max(Math.abs(direction.x), Math.abs(direction.y), Math.abs(direction.z)) >= AXIS_COSINE;

// Which views carry marks: core views with one world scale (bas-relief R10). A user view only when its right and up axes name
// object sides, each within 1 degree of a world axis (custom-cameras R23).
export function isMarkableView(record: RigCameraRecord): boolean {
  if (record.role !== 'core' || record.relief) return false;
  if (!record.up) return true;
  const { right, up } = readViewBasis(record);
  return liesAlongAxis(right) && liesAlongAxis(up);
}

// Snapshot-orientation R1: the marked views among a sheet's tiles as plain geometry, read from the same camera the tile is rendered with.
export function describeMarkedViews(cameras: readonly RigCameraRecord[], placements: readonly TilePlacement[]): MarkedView[] {
  return placements.flatMap((placement) => {
    const record = cameras[placement.cameraIndex]!;
    if (!isMarkableView(record)) return [];
    const camera = createViewCamera(record, placement.window) as OrthographicCamera;
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    const u = camera.position.dot(right);
    const v = camera.position.dot(up);
    return [
      {
        content: placement.content,
        right: right.toArray(),
        up: up.toArray(),
        across: [u + camera.left, u + camera.right] as const,
        down: [v + camera.top, v + camera.bottom] as const,
      },
    ];
  });
}

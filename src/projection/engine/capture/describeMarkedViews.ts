import { Vector3 } from 'three';
import type { MarkedView } from '../../../viewMarks';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import type { RigCameraRecord } from '../rig/rigTypes';
import type { TilePlacement } from './layout/layoutTypes';

// Snapshot-orientation R1: the core views among a sheet's tiles as plain geometry, read from the same camera the tile is rendered with.
export function describeMarkedViews(cameras: readonly RigCameraRecord[], placements: readonly TilePlacement[]): MarkedView[] {
  return placements.flatMap((placement) => {
    const record = cameras[placement.cameraIndex]!;
    if (record.role !== 'core') return [];
    const camera = orthographicCameraFromRecord(record, placement.window);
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

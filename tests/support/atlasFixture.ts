import type { AtlasRecord } from '../../src/projection/engine/capture/captureTypes';

// An atlas record with the given per-camera square sides, in camera order (six core views first, then aux).
export function createAtlasRecord(squarePx: number[], sizePx = 64): AtlasRecord {
  return { canvas: { width: sizePx, height: sizePx }, kind: 'core', cameraIds: squarePx.map((_, index) => `camera-${index}`), squarePx, layout: 'trimmed', shrinkShare: 0, droppedAuxIds: [] };
}

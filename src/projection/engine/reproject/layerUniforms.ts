import { Vector3, type DataArrayTexture, type IUniform } from 'three';
import { FACING_CUTOFF_DEGREES } from '../rig/rigTypes';
import type { RigCameraRecord } from '../rig/rigTypes';
import { orthographicCameraFromRecord } from '../rig/orthographicCameraFromRecord';
import type { CoreResources } from './buildCoreResources';
import { DEPTH_SLOPE_FACTOR, DEPTH_TOLERANCE, computeTaperWidthPx } from './reprojectParams';

const LAYER_SLOTS = 6;

// Uniforms for shaders/layerProjection.glsl from any list of cameras (at most six) and their depth and reach map arrays.
export function createCameraUniforms(
  cameraRecords: RigCameraRecord[],
  depth: DataArrayTexture,
  reach: DataArrayTexture,
  mapSizePx: number,
): Record<string, IUniform> {
  // The shader declares six slots; a shorter list repeats its last camera, which the shader never indexes past.
  const records = Array.from({ length: LAYER_SLOTS }, (_, i) => cameraRecords[Math.min(i, cameraRecords.length - 1)]!);
  const cameras = records.map((record) => orthographicCameraFromRecord(record));
  const axis = (column: number): Vector3[] =>
    cameras.map((camera) => new Vector3().setFromMatrixColumn(camera.matrixWorld, column).normalize());
  return {
    uDepth: { value: depth },
    uReach: { value: reach },
    uPos: { value: cameras.map((camera) => camera.position.clone()) },
    uRight: { value: axis(0) },
    uUp: { value: axis(1) },
    uFwd: { value: axis(2).map((backward) => backward.negate()) },
    uHalf: { value: records.map((record) => record.frustum.right) },
    uNear: { value: records.map((record) => record.frustum.near) },
    uFar: { value: records.map((record) => record.frustum.far) },
    uTol: { value: DEPTH_TOLERANCE },
    uSlope: { value: DEPTH_SLOPE_FACTOR },
    uMapSize: { value: mapSizePx },
    uCutCos: { value: Math.cos((FACING_CUTOFF_DEGREES * Math.PI) / 180) },
    uUseReach: { value: 1 },
    uTaper: { value: computeTaperWidthPx(mapSizePx) },
  };
}

// The six core cameras and their maps.
export function createLayerUniforms(resources: CoreResources): Record<string, IUniform> {
  return createCameraUniforms(resources.cameras, resources.depth, resources.reach, resources.mapSizePx);
}

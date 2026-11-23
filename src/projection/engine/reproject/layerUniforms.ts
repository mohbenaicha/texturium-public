import { Vector3, type DataArrayTexture, type IUniform } from 'three';
import { FACING_CUTOFF_DEGREES, type RigCameraRecord } from '../rig/rigTypes';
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
    uCutCos: { value: 0 }, // R13: only texels turned away from the camera are rejected; the set's max angle (R55) replaces this in createLayerUniforms
    uUseReach: { value: 1 },
    uTaper: { value: computeTaperWidthPx(mapSizePx) },
  };
}

// The six core cameras and their maps, with no angle limit: for the passes whose result is kept when the limit changes (the aux base
// and the overlap table, R55).
export function createUnlimitedLayerUniforms(resources: CoreResources): Record<string, IUniform> {
  return createCameraUniforms(resources.cameras, resources.depth, resources.reach, resources.mapSizePx);
}

// R17: the six core cameras for the aux skip check. A texel the cores see only beyond the close-up cutoff does not count as covered,
// since the close-ups were chosen to fill exactly those. Fixed at the cutoff: neither the set's max angle (R55) nor R13's plain
// facing test applies, because the aux base is built once.
export function createSkipCoverageUniforms(resources: CoreResources): Record<string, IUniform> {
  return { ...createUnlimitedLayerUniforms(resources), uCutCos: { value: Math.cos((FACING_CUTOFF_DEGREES * Math.PI) / 180) } };
}

// The six core cameras and their maps, held to the set's max angle (R55): every material made from the same resources shares the one
// `uCutCos` object, so a single write moves all of them.
export function createLayerUniforms(resources: CoreResources): Record<string, IUniform> {
  const uniforms = createUnlimitedLayerUniforms(resources);
  return resources.cutCos ? { ...uniforms, uCutCos: resources.cutCos } : uniforms;
}

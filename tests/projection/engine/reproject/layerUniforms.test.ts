import { DataArrayTexture, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createCameraUniforms, createLayerUniforms, createSkipCoverageUniforms } from '../../../../src/projection/engine/reproject/layerUniforms';
import { FACING_CUTOFF_DEGREES } from '../../../../src/projection/engine/rig/rigTypes';
import { DEPTH_SLOPE_FACTOR, DEPTH_TOLERANCE, computeTaperWidthPx } from '../../../../src/projection/engine/reproject/reprojectParams';
import type { RigCameraRecord } from '../../../../src/projection/engine/rig/rigTypes';
import { createCameraRecord } from '../../../support/fakeRenderer';

// A camera on the +X axis looking at the origin, with its own frustum so each slot is recognisable.
function sideCamera(id: string, half: number, far: number): RigCameraRecord {
  return { ...createCameraRecord(id), position: [4, 0, 0], frustum: { left: -half, right: half, bottom: -half, top: half, near: 0.5, far } };
}

const vectors = (value: unknown): Vector3[] => value as Vector3[];

describe('createCameraUniforms', () => {
  it('engine R4 gives every one of the six shader slots a camera, a shorter list repeating its last camera', () => {
    const maps = [new DataArrayTexture(), new DataArrayTexture()] as const;
    const uniforms = createCameraUniforms([createCameraRecord('a'), sideCamera('b', 2, 9)], maps[0], maps[1], 64);
    expect(vectors(uniforms.uPos!.value)).toHaveLength(6);
    expect(uniforms.uHalf!.value).toEqual([1, 2, 2, 2, 2, 2]);
    expect(uniforms.uFar!.value).toEqual([5, 9, 9, 9, 9, 9]);
    expect(vectors(uniforms.uPos!.value)[5]!.equals(vectors(uniforms.uPos!.value)[1]!)).toBe(true);
  });

  it('engine R4 a single camera fills all six slots without reading past the list', () => {
    const uniforms = createCameraUniforms([sideCamera('only', 3, 7)], new DataArrayTexture(), new DataArrayTexture(), 32);
    expect(uniforms.uHalf!.value).toEqual([3, 3, 3, 3, 3, 3]);
    expect(uniforms.uNear!.value).toEqual([0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  });

  it('engine R4 a list longer than six is cut to the six slots the shader declares', () => {
    const cameras = Array.from({ length: 8 }, (_, i) => sideCamera(`c${i}`, i + 1, 9));
    const uniforms = createCameraUniforms(cameras, new DataArrayTexture(), new DataArrayTexture(), 32);
    expect(uniforms.uHalf!.value).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it('bas-relief R6 gives each slot the two relief numbers, zero for an orthographic camera', () => {
    const relief = { ...sideCamera('relief', 2, 9), relief: { planeDistance: 0.5, shrinkPerUnit: 0.1 } };
    const uniforms = createCameraUniforms([createCameraRecord('a'), relief], new DataArrayTexture(), new DataArrayTexture(), 32);
    expect(uniforms.uPlane!.value).toEqual([0, 0.5, 0.5, 0.5, 0.5, 0.5]);
    expect(uniforms.uShrink!.value).toEqual([0, 0.1, 0.1, 0.1, 0.1, 0.1]);
  });

  it('engine R13 describes each camera by position, right, up and forward unit vectors, forward being where it looks', () => {
    const uniforms = createCameraUniforms([sideCamera('side', 1, 9)], new DataArrayTexture(), new DataArrayTexture(), 32);
    const [position, right, up, forward] = [uniforms.uPos, uniforms.uRight, uniforms.uUp, uniforms.uFwd].map((entry) => vectors(entry!.value)[0]!);
    expect(position!.toArray()).toEqual([4, 0, 0]);
    expect(forward!.distanceTo(new Vector3(-1, 0, 0))).toBeLessThan(1e-6);
    for (const axis of [right!, up!, forward!]) expect(axis.length()).toBeCloseTo(1, 6);
    expect(Math.abs(right!.dot(up!))).toBeLessThan(1e-6);
    expect(Math.abs(right!.dot(forward!))).toBeLessThan(1e-6);
  });

  it('engine R14 carries the depth tolerance, the slope factor and the depth map size the visibility test needs', () => {
    const uniforms = createCameraUniforms([createCameraRecord('a')], new DataArrayTexture(), new DataArrayTexture(), 819);
    expect(uniforms.uTol!.value).toBe(DEPTH_TOLERANCE);
    expect(uniforms.uTol!.value).toBe(3e-3);
    expect(uniforms.uSlope!.value).toBe(DEPTH_SLOPE_FACTOR);
    expect(uniforms.uMapSize!.value).toBe(819);
  });

  it('engine R13 carries the edge taper width of the depth-map size, for every shader that weighs a layer', () => {
    const uniforms = createCameraUniforms([createCameraRecord('a')], new DataArrayTexture(), new DataArrayTexture(), 819);
    expect(uniforms.uTaper!.value).toBe(computeTaperWidthPx(819));
  });

  it('engine R13 R15 R21 the facing test only rejects texels turned away from the camera: no 75 degree cutoff', () => {
    const uniforms = createCameraUniforms([createCameraRecord('a')], new DataArrayTexture(), new DataArrayTexture(), 64);
    expect(uniforms.uCutCos!.value).toBe(0);
  });

  it('engine R44 hands the shader the very depth and reach arrays it was given and switches the reach test on', () => {
    const depth = new DataArrayTexture();
    const reach = new DataArrayTexture();
    const uniforms = createCameraUniforms([createCameraRecord('a')], depth, reach, 64);
    expect(uniforms.uDepth!.value).toBe(depth);
    expect(uniforms.uReach!.value).toBe(reach);
    expect(uniforms.uUseReach!.value).toBe(1);
  });

  it('engine R4 a call changes none of the records it reads and shares no vector between calls', () => {
    const record = sideCamera('side', 1, 9);
    const snapshot = JSON.stringify(record);
    const first = createCameraUniforms([record], new DataArrayTexture(), new DataArrayTexture(), 32);
    const second = createCameraUniforms([record], new DataArrayTexture(), new DataArrayTexture(), 32);
    expect(JSON.stringify(record)).toBe(snapshot);
    expect(vectors(first.uPos!.value)[0]).not.toBe(vectors(second.uPos!.value)[0]);
  });
});

describe('createLayerUniforms', () => {
  it('engine R4 builds the uniforms of the six core cameras with the session maps and map size', () => {
    const resources: CoreResources = {
      coreAtlas: new DataArrayTexture(),
      depth: new DataArrayTexture(),
      reach: new DataArrayTexture(),
      mapSizePx: 819,
      colorSizePx: 1105,
      cameras: Array.from({ length: 6 }, (_, i) => sideCamera(`core-${i}`, i + 1, 9)),
      dispose: () => undefined,
    };
    const uniforms = createLayerUniforms(resources);
    expect(uniforms.uHalf!.value).toEqual([1, 2, 3, 4, 5, 6]);
    expect(uniforms.uDepth!.value).toBe(resources.depth);
    expect(uniforms.uReach!.value).toBe(resources.reach);
    expect(uniforms.uMapSize!.value).toBe(819);
  });

  const resourcesWith = (cutCos?: { value: number }): CoreResources => ({
    coreAtlas: new DataArrayTexture(),
    depth: new DataArrayTexture(),
    reach: new DataArrayTexture(),
    mapSizePx: 64,
    colorSizePx: 64,
    cameras: Array.from({ length: 6 }, (_, i) => sideCamera(`core-${i}`, 1, 9)),
    ...(cutCos ? { cutCos } : {}),
    dispose: () => undefined,
  });

  it('engine R55 the cut cosine is the set\'s one shared uniform object, so every material made from the set follows one write', () => {
    const shared = { value: 0.5 };
    const resources = resourcesWith(shared);
    const first = createLayerUniforms(resources);
    const second = createLayerUniforms(resources);
    expect(first.uCutCos).toBe(shared);
    expect(second.uCutCos).toBe(shared);
    shared.value = 0.9;
    expect(first.uCutCos!.value).toBe(0.9);
  });

  it('engine R55 resources built without a limit keep the plain facing test (cut cosine 0)', () => {
    expect(createLayerUniforms(resourcesWith()).uCutCos!.value).toBe(0);
  });

  it('engine R17 the aux skip check counts a texel as covered only up to the 75 degree close-up cutoff, so close-ups that fill grazing texels are kept', () => {
    const uniforms = createSkipCoverageUniforms(resourcesWith());
    expect(uniforms.uCutCos!.value).toBeCloseTo(Math.cos((FACING_CUTOFF_DEGREES * Math.PI) / 180), 10);
    expect(uniforms.uCutCos!.value).toBeGreaterThan(0);
  });

  it('engine R17 the skip check coverage ignores the set\'s max angle (R55) and shares no cut object with it', () => {
    const shared = { value: 0.9 };
    const uniforms = createSkipCoverageUniforms(resourcesWith(shared));
    expect(uniforms.uCutCos).not.toBe(shared);
    shared.value = 0.1;
    expect(uniforms.uCutCos!.value).toBeCloseTo(Math.cos((FACING_CUTOFF_DEGREES * Math.PI) / 180), 10);
  });
});

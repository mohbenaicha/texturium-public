import { DataArrayTexture, DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createGpuSetUniforms, createLiveBlendMaterial } from '../../../../src/projection/engine/reproject/liveBlendMaterial';
import { createCameraRecord } from '../../../support/fakeRenderer';

const resources: CoreResources = {
  coreAtlas: new DataArrayTexture(),
  depth: new DataArrayTexture(),
  reach: new DataArrayTexture(),
  mapSizePx: 819,
  colorSizePx: 1105,
  cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
  dispose: () => undefined,
};

const valuesOf = (uniforms: Record<string, { value: unknown }>, names: string[]): unknown[] => names.map((name) => uniforms[name]!.value);

describe('createGpuSetUniforms', () => {
  it('engine R38 returns exactly the uniforms whose values come from the GPU set', () => {
    const uniforms = createGpuSetUniforms(resources, new DataTexture(), { texture: new DataTexture() });

    expect(Object.keys(uniforms).sort()).toEqual(
      ['uAuxBase', 'uBrush', 'uColorSize', 'uCoreAtlas', 'uCutCos', 'uDepth', 'uFar', 'uFwd', 'uHalf', 'uMapSize', 'uNear', 'uPlane', 'uPos', 'uReach', 'uRight', 'uRmax', 'uShrink', 'uSlope','uTaper', 'uTol', 'uUp', 'uUseReach'],
    );
  });

  it('engine R38 a new live material starts with the same values, with and without brush maps', () => {
    const auxBase = new DataTexture();
    for (const brush of [{ texture: new DataTexture() }, undefined]) {
      const uniforms = createGpuSetUniforms(resources, auxBase, brush);
      const material = createLiveBlendMaterial(resources, auxBase, { brush });
      const names = Object.keys(uniforms);

      expect(valuesOf(material.uniforms, names)).toEqual(valuesOf(uniforms, names));
      expect(material.uniforms.uBrush!.value).toBe(uniforms.uBrush!.value);
      material.dispose();
    }
  });
});

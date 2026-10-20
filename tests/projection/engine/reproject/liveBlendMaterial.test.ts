import { DataArrayTexture, DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createLiveBlendMaterial } from '../../../../src/projection/engine/reproject/liveBlendMaterial';
import { createCameraRecord } from '../../../support/fakeRenderer';

function resources(colorSizePx: number, mapSizePx: number): CoreResources {
  return {
    coreAtlas: new DataArrayTexture(),
    depth: new DataArrayTexture(),
    reach: new DataArrayTexture(),
    mapSizePx,
    colorSizePx,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  };
}

describe('createLiveBlendMaterial', () => {
  it('TestR49_the_colour_layers_and_the_depth_reach_brush_maps_get_their_own_sizes', () => {
    const material = createLiveBlendMaterial(resources(1105, 819), new DataTexture());
    expect(material.uniforms.uColorSize!.value).toBe(1105);
    expect(material.uniforms.uMapSize!.value).toBe(819);
    material.dispose();
  });

  it('TestR49_the_shader_clamps_colour_by_uColorSize_and_the_brush_by_uMapSize', () => {
    const material = createLiveBlendMaterial(resources(1105, 819), new DataTexture());
    const source = material.fragmentShader;
    expect(source).toMatch(/colorInset\s*=\s*vec2\(0\.5 \/ uColorSize\)/);
    expect(source).toMatch(/brushInset\s*=\s*vec2\(0\.5 \/ uMapSize\)/);
    expect(source).toMatch(/texture\(uBrush,[^;]*brushInset/);
    expect(source).toMatch(/textureLod\(uCoreAtlas,[^;]*colorInset/);
    expect(source).toMatch(/dFdx\(imageUv \* uColorSize\)/);
    expect(source).toMatch(/dFdy\(imageUv \* uColorSize\)/);
    material.dispose();
  });
});

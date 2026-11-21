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

  it('mask-mode R3 the hard blend is a compile-time define; the soft material has none (the albedo shader is unchanged)', () => {
    const soft = createLiveBlendMaterial(resources(64, 64), new DataTexture());
    const hard = createLiveBlendMaterial(resources(64, 64), new DataTexture(), { blend: 'hard' });
    expect(soft.defines).toEqual({});
    expect(hard.defines).toEqual({ HARD_BLEND: 1 });
    expect(hard.fragmentShader).toBe(soft.fragmentShader); // one source; the define picks the branch
    soft.dispose();
    hard.dispose();
  });

  it('mask-mode R9 every material starts at opacity 1 and the underlay mix is compiled out of the bake', () => {
    const material = createLiveBlendMaterial(resources(64, 64), new DataTexture(), { blend: 'hard', uvSpace: true });
    expect(material.uniforms.uMaskOpacity!.value).toBe(1);
    expect(material.uniforms.uUnderlay!.value).not.toBeUndefined();
    const source = material.fragmentShader;
    const mix = source.indexOf('texture(uUnderlay');
    expect(mix).toBeGreaterThan(source.lastIndexOf('#ifndef BAKE_UV', mix)); // inside an #ifndef BAKE_UV block
    expect(source.indexOf('#endif', source.lastIndexOf('#ifndef BAKE_UV', mix))).toBeGreaterThan(mix);
    material.dispose();
  });

  it('mask-mode R3 the hard branch reads the winner from the atlas at level 0 and drops the soft terms', () => {
    const source = createLiveBlendMaterial(resources(64, 64), new DataTexture(), { blend: 'hard' }).fragmentShader;
    const hard = source.slice(source.indexOf('#ifdef HARD_BLEND'));
    expect(hard).toMatch(/texel\.a < 0\.5 \|\| gain <= 0\.5/);
    expect(hard).toMatch(/g > 0\.001/);
    expect(hard).toMatch(/gain >= 1\.5 \|\| uLayerValue\[i\] >= 0\.95/);
    expect(hard).toMatch(/textureLod\(uCoreAtlas,[^;]*, 0\.0\)/);
  });
});

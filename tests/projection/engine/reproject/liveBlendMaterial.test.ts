import { Color, DataArrayTexture, DataTexture, Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { createLayerUniforms } from '../../../../src/projection/engine/reproject/layerUniforms';
import { createLiveBlendMaterial } from '../../../../src/projection/engine/reproject/liveBlendMaterial';
import { AUX_FADE_END, AUX_FADE_START, NEUTRAL_LAYER_VALUE, REACH_CAP_FRACTION, SHARPNESS_EXPONENT } from '../../../../src/projection/engine/reproject/reprojectParams';
import { MAX_GAIN } from '../../../../src/projection/engine/weights/brushMaps';
import { EXCLUSIVE_GAIN_START, EXCLUSIVE_VALUE_START } from '../../../../src/projection/engine/weights/layerExclusivity';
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

  it('engine R38 mask-mode R9 a new material declares exactly these uniforms with these starting values', () => {
    const core = resources(1105, 819);
    const auxBase = new DataTexture();
    const brush = { texture: new DataTexture() };

    const material = createLiveBlendMaterial(core, auxBase, { brush });

    const values = Object.fromEntries(Object.entries(material.uniforms).map(([name, uniform]) => [name, uniform.value as unknown]));
    const neutral = values['uUnderlay'] as DataTexture;
    expect(Array.from(neutral.image.data as Uint8Array)).toEqual([255, 255, 255, 255]);
    expect(values['uExisting']).toBe(neutral);
    expect(values['uExistingLabels']).toBe(neutral);
    expect(values['uCoreAtlas']).toBe(core.coreAtlas);
    expect(values['uAuxBase']).toBe(auxBase);
    expect(values['uBrush']).toBe(brush.texture);
    expect(values).toEqual({
      ...Object.fromEntries(Object.entries(createLayerUniforms(core)).map(([name, uniform]) => [name, uniform.value as unknown])),
      uCoreAtlas: core.coreAtlas,
      uColorSize: 1105,
      uAuxBase: auxBase,
      uBrush: brush.texture,
      uLayerValue: Array.from({ length: 6 }, () => NEUTRAL_LAYER_VALUE),
      uRmax: REACH_CAP_FRACTION * 819,
      uSharp: SHARPNESS_EXPONENT,
      // engine R60-R66: no Layer drag open
      uDragKind: 0,
      uBaseValue: Array.from({ length: 6 }, () => NEUTRAL_LAYER_VALUE),
      uDragSteps: new Vector3(0, 0, 1),
      uDragged: [0, 0, 0, 0, 0, 0],
      uRaise: 0,
      uOrder: [0, 1, 2, 3, 4, 5],
      uAuxFade: new Vector2(AUX_FADE_START, AUX_FADE_END),
      uExclusiveValue: EXCLUSIVE_VALUE_START,
      uExclusiveGain: EXCLUSIVE_GAIN_START,
      uMaxGain: MAX_GAIN,
      uBg: new Color(0x000000),
      uUnlit: 0,
      uUnderlay: neutral,
      uMaskOpacity: 1,
      uExistingMode: 0,
      uExisting: neutral,
      uExistingLabels: neutral,
      uExistingPalette: Array.from({ length: 32 }, () => new Color(0x000000)),
    });
    material.dispose();
  });

  it('engine R38 without brush maps a 1 x 1 x 6 texture of gain 1 is bound', () => {
    const material = createLiveBlendMaterial(resources(64, 64), new DataTexture());
    const bound = material.uniforms.uBrush!.value as DataArrayTexture;
    expect([bound.image.width, bound.image.height, bound.image.depth]).toEqual([1, 1, 6]);
    expect(Array.from(bound.image.data as ArrayLike<number>)).toEqual(Array.from({ length: 6 }, () => 0x3c00));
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

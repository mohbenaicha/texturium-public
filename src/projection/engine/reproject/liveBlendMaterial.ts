import { Color, DataArrayTexture, DataTexture, DoubleSide, HalfFloatType, NearestFilter, NoBlending, RedFormat, ShaderMaterial, Vector2, Vector3, type IUniform, type Texture } from 'three';
import type { CoreResources } from './buildCoreResources';
import { LAYER_PROJECTION_GLSL } from './layerProjectionShader';
import { createLayerUniforms } from './layerUniforms';
import { MAX_GAIN } from '../weights/brushMaps';
import { EXCLUSIVE_GAIN_START, EXCLUSIVE_VALUE_START } from '../weights/layerExclusivity';
import { AUX_FADE_END, AUX_FADE_START, NEUTRAL_LAYER_VALUE, REACH_CAP_FRACTION, SHARPNESS_EXPONENT } from './reprojectParams';
import dragLevelGlsl from './shaders/dragLevel.glsl?raw';
import edgeMultiplierGlsl from './shaders/edgeMultiplier.glsl?raw';
import levelRuleGlsl from './shaders/levelRule.glsl?raw';
import gainWeightGlsl from './shaders/gainWeight.glsl?raw';
import liveBlendFragment from './shaders/liveBlend.frag.glsl?raw';
import liveBlendVertex from './shaders/liveBlend.vert.glsl?raw';

interface LiveBlendOptions {
  uvSpace?: boolean; // draw the mesh into its UV square instead of the viewport (the bake, R30)
  brush?: { texture: Texture } | undefined; // the brush maps (R24); without them every gain is 1
  blend?: 'soft' | 'hard'; // the set kind policy's blend (mask-mode R3); absent is soft, the shader of before masks
  level?: boolean; // R60: a level set, where the layer value and the brush make one level
}

// A 1 x 1 x 6 texture of gain 1, bound when there are no brush maps. Its sampler is clamped, so any coordinate reads 1.
let neutralBrushTexture: DataArrayTexture | undefined;
function getNeutralBrushTexture(): DataArrayTexture {
  if (!neutralBrushTexture) {
    neutralBrushTexture = new DataArrayTexture(new Uint16Array(6).fill(0x3c00), 1, 1, 6);
    neutralBrushTexture.format = RedFormat;
    neutralBrushTexture.type = HalfFloatType;
    neutralBrushTexture.minFilter = NearestFilter;
    neutralBrushTexture.magFilter = NearestFilter;
    neutralBrushTexture.generateMipmaps = false;
    neutralBrushTexture.needsUpdate = true;
  }
  return neutralBrushTexture;
}

// A 1 x 1 white texture bound as the underlay until a mask set gives a picture (mask-mode R9).
let neutralUnderlayTexture: DataTexture | undefined;
function getNeutralUnderlayTexture(): DataTexture {
  if (!neutralUnderlayTexture) {
    neutralUnderlayTexture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    neutralUnderlayTexture.needsUpdate = true;
  }
  return neutralUnderlayTexture;
}

// R38: the uniforms whose values come from a GPU set, declared once. A new material starts with them, and a rebuild writes
// exactly these into the live material; every other uniform of that material belongs to the session and survives.
export function createGpuSetUniforms(resources: CoreResources, auxBase: Texture, brush?: { texture: Texture }): Record<string, IUniform> {
  return {
    ...createLayerUniforms(resources),
    uCoreAtlas: { value: resources.coreAtlas },
    uColorSize: { value: resources.colorSizePx },
    uAuxBase: { value: auxBase },
    uBrush: { value: brush?.texture ?? getNeutralBrushTexture() },
    uRmax: { value: REACH_CAP_FRACTION * resources.mapSizePx },
  };
}

// R13, R16, R19-R21, R24, R30, R40, R42: the live viewport material. Every layer value starts at 0.5 (multiplier 1) and every
// brush gain at 1, so the weight is cos times the edge taper. auxBase is the UV-space aux accumulation (texture of accumulateAuxBase). The bake
// uses the same material in UV space, so preview and bake share one weight function (R33).
export function createLiveBlendMaterial(resources: CoreResources, auxBase: Texture, options: LiveBlendOptions = {}): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: liveBlendVertex,
    fragmentShader: `${LAYER_PROJECTION_GLSL}\n${edgeMultiplierGlsl}\n${gainWeightGlsl}\n${levelRuleGlsl}\n${dragLevelGlsl}\n${liveBlendFragment}`,
    defines: { ...(options.uvSpace ? { BAKE_UV: 1 } : {}), ...(options.blend === 'hard' ? { HARD_BLEND: 1 } : {}), ...(options.level ? { LEVEL_BLEND: 1 } : {}) },
    ...(options.uvSpace ? { side: DoubleSide, depthTest: false, depthWrite: false, blending: NoBlending } : {}),
    uniforms: {
      ...createGpuSetUniforms(resources, auxBase, options.brush),
      uLayerValue: { value: Array.from({ length: 6 }, () => NEUTRAL_LAYER_VALUE) },
      uSharp: { value: SHARPNESS_EXPONENT },
      uDragKind: { value: 0 },
      uBaseValue: { value: Array.from({ length: 6 }, () => NEUTRAL_LAYER_VALUE) },
      uDragSteps: { value: new Vector3(0, 0, 1) },
      uDragged: { value: Array.from({ length: 6 }, () => 0) },
      uRaise: { value: 0 },
      uOrder: { value: [0, 1, 2, 3, 4, 5] },
      uAuxFade:{ value: new Vector2(AUX_FADE_START, AUX_FADE_END) },
      uExclusiveValue: { value: EXCLUSIVE_VALUE_START },
      uExclusiveGain: { value: EXCLUSIVE_GAIN_START },
      uMaxGain: { value: MAX_GAIN },
      uBg: { value: new Color(0x000000) },
      uUnlit: { value: 0 },
      uUnderlay: { value: getNeutralUnderlayTexture() },
      uMaskOpacity: { value: 1 },
      uExistingMode: { value: 0 },
      uExisting: { value: getNeutralUnderlayTexture() },
      uExistingLabels: { value: getNeutralUnderlayTexture() },
      uExistingPalette: { value: Array.from({ length: 32 }, () => new Color(0x000000)) },
    },
  });
}

export function setLayerValue(material: ShaderMaterial, layer: number, value: number): void {
  (material.uniforms.uLayerValue!.value as number[])[layer] = value;
}

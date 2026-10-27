import { Color, ShaderMaterial } from 'three';
import type { CoreResources } from './buildCoreResources';
import { createLayerUniforms } from './layerUniforms';
import layerCoverageFragment from './shaders/layerCoverage.frag.glsl?raw';
import layerProjectionGlsl from './shaders/layerProjection.glsl?raw';
import liveBlendVertex from './shaders/liveBlend.vert.glsl?raw';

const TINT_TOP_STRENGTH = 0.4; // the tint's alpha when the flash is at full opacity: the model's texture always shows through
const TINT = new Color(1.0, 0.85, 0.35); // a warm light; its red is 1 so the GPU probe can read coverage from the red channel

// Mode R16: the materials that tint one layer's coverage at a fixed strength (the mode flash). A material is made when a
// layer is first asked for and reused; it reads the session's depth and reach maps, so no texture of its own is held. The flash moves
// the material's `opacity` between 0 and 1; before each draw it becomes the tint's strength.
export class LayerCoverageMaterials {
  private readonly materials = new Map<number, ShaderMaterial>();

  materialFor(core: CoreResources, layer: number): ShaderMaterial {
    let material = this.materials.get(layer);
    if (!material) {
      material = new ShaderMaterial({
        vertexShader: liveBlendVertex,
        fragmentShader: `${layerProjectionGlsl}\n${layerCoverageFragment}`,
        uniforms: { ...createLayerUniforms(core), uLayer: { value: layer }, uStrength: { value: 0 }, uTint: { value: TINT } },
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
        opacity: 0,
      });
      const tinted = material;
      tinted.onBeforeRender = () => {
        tinted.uniforms.uStrength!.value = tinted.opacity * TINT_TOP_STRENGTH;
      };
      this.materials.set(layer, material);
    }
    return material;
  }

  // After a context-loss rebuild: the materials stay (the viewport may hold one) and only read the new maps.
  refresh(core: CoreResources): void {
    const fresh = createLayerUniforms(core);
    for (const material of this.materials.values()) {
      for (const [name, uniform] of Object.entries(fresh)) material.uniforms[name]!.value = uniform.value;
    }
  }

  dispose(): void {
    for (const material of this.materials.values()) material.dispose();
    this.materials.clear();
  }
}

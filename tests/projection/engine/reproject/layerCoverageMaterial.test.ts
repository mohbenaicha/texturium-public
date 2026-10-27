import { DataArrayTexture } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import { LayerCoverageMaterials } from '../../../../src/projection/engine/reproject/layerCoverageMaterial';
import { createCameraRecord } from '../../../support/fakeRenderer';

function resources(mapSizePx = 64): CoreResources {
  return {
    coreAtlas: new DataArrayTexture(),
    depth: new DataArrayTexture(),
    reach: new DataArrayTexture(),
    mapSizePx,
    colorSizePx: 128,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  };
}

describe('LayerCoverageMaterials', () => {
  it('mode R16 makes one material per layer, naming the layer it shows', () => {
    const core = resources();
    const materials = new LayerCoverageMaterials();
    const layers = [0, 1, 5].map((layer) => materials.materialFor(core, layer));
    expect(new Set(layers).size).toBe(3);
    expect(layers.map((material) => material.uniforms.uLayer!.value)).toEqual([0, 1, 5]);
    materials.dispose();
  });

  it('mode R16 hands back the same material every time one layer is asked for again', () => {
    const core = resources();
    const materials = new LayerCoverageMaterials();
    expect(materials.materialFor(core, 2)).toBe(materials.materialFor(core, 2));
    materials.dispose();
  });

  it('mode R16 marks coverage at one strength: the fragment shader reads no layer value or brush', () => {
    const core = resources();
    const materials = new LayerCoverageMaterials();
    const material = materials.materialFor(core, 0);
    expect(material.fragmentShader).toMatch(/layerSees\(uLayer/);
    expect(material.fragmentShader).toMatch(/gl_FragColor = vec4\(uTint \* seen, seen \* uStrength\)/);
    expect(Object.keys(material.uniforms)).not.toContain('uBrush');
    expect(Object.keys(material.uniforms)).not.toContain('uValue');
    materials.dispose();
  });

  it('mode R16 is a light tint over the model: translucent, writes no depth, never stronger than 40% and fully clear at opacity 0', () => {
    const core = resources();
    const materials = new LayerCoverageMaterials();
    const material = materials.materialFor(core, 0);
    expect(material.transparent).toBe(true);
    expect(material.depthWrite).toBe(false);
    material.opacity = 0;
    material.onBeforeRender({} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    expect(material.uniforms.uStrength!.value).toBe(0);
    material.opacity = 1;
    material.onBeforeRender({} as never, {} as never, {} as never, {} as never, {} as never, {} as never);
    expect(material.uniforms.uStrength!.value).toBeGreaterThan(0);
    expect(material.uniforms.uStrength!.value).toBeLessThanOrEqual(0.4);
    materials.dispose();
  });

  it('engine R35 holds no texture of its own: the uniforms point at the session depth and reach maps', () => {
    const core = resources(819);
    const materials = new LayerCoverageMaterials();
    const material = materials.materialFor(core, 3);
    expect(material.uniforms.uDepth!.value).toBe(core.depth);
    expect(material.uniforms.uReach!.value).toBe(core.reach);
    expect(material.uniforms.uMapSize!.value).toBe(819);
    materials.dispose();
  });

  it('engine R38 after a rebuild, refresh points every existing material at the new maps and keeps the material objects', () => {
    const materials = new LayerCoverageMaterials();
    const before = resources(64);
    const first = materials.materialFor(before, 0);
    const second = materials.materialFor(before, 4);
    const after = resources(96);
    materials.refresh(after);
    expect(materials.materialFor(after, 0)).toBe(first);
    expect(materials.materialFor(after, 4)).toBe(second);
    for (const material of [first, second]) {
      expect(material.uniforms.uDepth!.value).toBe(after.depth);
      expect(material.uniforms.uReach!.value).toBe(after.reach);
      expect(material.uniforms.uMapSize!.value).toBe(96);
    }
    materials.dispose();
  });

  it('engine R38 refresh keeps each material on its own layer', () => {
    const materials = new LayerCoverageMaterials();
    const material = materials.materialFor(resources(), 4);
    materials.refresh(resources(96));
    expect(material.uniforms.uLayer!.value).toBe(4);
    materials.dispose();
  });

  it('engine R38 refresh with no material made yet does nothing and does not throw', () => {
    const materials = new LayerCoverageMaterials();
    expect(() => materials.refresh(resources())).not.toThrow();
    materials.dispose();
  });

  it('engine R35 dispose disposes every material and a layer asked for afterwards gets a fresh one', () => {
    const core = resources();
    const materials = new LayerCoverageMaterials();
    const old = materials.materialFor(core, 1);
    let disposed = 0;
    old.addEventListener('dispose', () => (disposed += 1));
    materials.dispose();
    expect(disposed).toBe(1);
    const fresh = materials.materialFor(core, 1);
    expect(fresh).not.toBe(old);
    materials.dispose();
  });
});

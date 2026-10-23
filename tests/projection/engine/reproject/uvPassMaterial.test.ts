import { AddEquation, CustomBlending, DoubleSide, NoBlending, OneFactor } from 'three';
import { describe, expect, it } from 'vitest';
import { createUvMaterial } from '../../../../src/projection/engine/reproject/uvPassMaterial';

const FRAGMENT = 'void main() { gl_FragColor = vec4(1.0); }';

describe('createUvMaterial', () => {
  it('engine R16 an additive pass adds each fragment into the target with one-to-one factors for colour and alpha', () => {
    const material = createUvMaterial(FRAGMENT, {}, true);
    expect(material.blending).toBe(CustomBlending);
    expect([material.blendEquation, material.blendEquationAlpha]).toEqual([AddEquation, AddEquation]);
    expect([material.blendSrc, material.blendDst]).toEqual([OneFactor, OneFactor]);
    expect([material.blendSrcAlpha, material.blendDstAlpha]).toEqual([OneFactor, OneFactor]);
    material.dispose();
  });

  it('engine R16 a non-additive pass replaces what is in the target', () => {
    const material = createUvMaterial(FRAGMENT, {}, false);
    expect(material.blending).toBe(NoBlending);
    material.dispose();
  });

  it('engine R30 either pass flattens the mesh into UV space with no depth test, no depth write and both triangle sides', () => {
    for (const additive of [true, false]) {
      const material = createUvMaterial(FRAGMENT, {}, additive);
      expect(material.side).toBe(DoubleSide);
      expect(material.depthTest).toBe(false);
      expect(material.depthWrite).toBe(false);
      material.dispose();
    }
  });

  it('engine R13 puts the shared layer projection code before the caller fragment shader and keeps the caller code intact', () => {
    const material = createUvMaterial(FRAGMENT, {}, false);
    expect(material.fragmentShader.endsWith(FRAGMENT)).toBe(true);
    expect(material.fragmentShader.indexOf('layerSees')).toBeGreaterThanOrEqual(0);
    expect(material.fragmentShader.indexOf('layerSees')).toBeLessThan(material.fragmentShader.indexOf(FRAGMENT));
    material.dispose();
  });

  it('engine R30 draws with the UV-space vertex shader that carries each texel world position and normal', () => {
    const material = createUvMaterial(FRAGMENT, {}, false);
    expect(material.vertexShader).toMatch(/gl_Position\s*=\s*vec4\(uv \* 2\.0 - 1\.0/);
    expect(material.vertexShader).toMatch(/out vec3 vWorld/);
    expect(material.vertexShader).toMatch(/out vec3 vN/);
    material.dispose();
  });

  it('engine R16 uses the uniform set it is given, so the caller can change values after the material exists', () => {
    const uniforms = { uLayer: { value: 2 } };
    const material = createUvMaterial(FRAGMENT, uniforms, true);
    expect(material.uniforms.uLayer).toBe(uniforms.uLayer);
    uniforms.uLayer.value = 4;
    expect(material.uniforms.uLayer!.value).toBe(4);
    material.dispose();
  });
});

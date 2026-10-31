import { DataArrayTexture, Mesh, ShaderMaterial, Vector4, type Material, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import type { BrushMaps } from '../../../../src/projection/engine/weights/brushMaps';
import { stampBrush, type BrushStamp } from '../../../../src/projection/engine/weights/stampBrush';
import { FULL_EXPOSURE } from '../../../../src/projection/engine/weights/strokeCoverage';
import { createCameraRecord } from '../../../support/fakeRenderer';

const MAP_SIZE = 64;

function setup() {
  const drawn: Material[] = [];
  const disposed: Material[] = [];
  const renderer = {
    getRenderTarget: () => null,
    getActiveCubeFace: () => 0,
    getActiveMipmapLevel: () => 0,
    setRenderTarget: () => undefined,
    render: (scene: { children: Mesh[] }) => void drawn.push(scene.children[0]!.material as Material),
  } as unknown as WebGLRenderer;
  const kept = new Map<string, ShaderMaterial>();
  const scratchTarget = { texture: new DataArrayTexture(), scissor: new Vector4(), scissorTest: false };
  const coverageTarget = { texture: new DataArrayTexture(), scissor: new Vector4(), scissorTest: false };
  const brush = {
    mapSizePx: MAP_SIZE,
    texture: new DataArrayTexture(),
    target: { scissor: new Vector4(), scissorTest: false },
    acquireScratch: () => scratchTarget,
    acquireCoverage: () => coverageTarget,
    passMaterial: (name: string, make: () => ShaderMaterial) => {
      let material = kept.get(name);
      if (!material) {
        material = make();
        material.addEventListener('dispose', () => disposed.push(material!));
        kept.set(name, material);
      }
      return material;
    },
  } as unknown as BrushMaps;
  const core = {
    coreAtlas: new DataArrayTexture(),
    depth: new DataArrayTexture(),
    reach: new DataArrayTexture(),
    mapSizePx: MAP_SIZE,
    colorSizePx: 128,
    cameras: Array.from({ length: 6 }, (_, i) => createCameraRecord(`core-${i}`)),
    dispose: () => undefined,
  } as CoreResources;
  const stamp = (op: BrushStamp['op'], strength = 0.5, exposure?: number): void =>
    void stampBrush(
      renderer,
      brush,
      core,
      { point: [0, 0, 0], radiusWorld: 0.3, hardness: 0.5, strength, op, ...(exposure === undefined ? {} : { exposure }) },
      [true, true, false, false, false, false],
      [0.5, 0.5, 0.5, 0.5, 0.5, 0.5],
    );
  return { drawn, disposed, stamp, scratchTarget, coverageTarget };
}

describe('stampBrush', () => {
  it('R24 every stamp of a stroke draws with the same two materials, and none is disposed between stamps (a disposed material makes the GPU link its program again)', () => {
    const { drawn, disposed, stamp } = setup();
    stamp('add');
    const firstStamp = [...drawn];
    expect(firstStamp.length).toBeGreaterThan(0);
    for (let i = 0; i < 20; i += 1) stamp('add');
    expect(new Set(drawn).size).toBe(new Set(firstStamp).size);
    expect(new Set(drawn).size).toBe(2); // the stamp pass and the copy pass
    expect(disposed).toHaveLength(0);
  });

  it('R24 a later stamp sets its own point, radius, strength and operation on the kept material', () => {
    const { drawn, stamp } = setup();
    stamp('add', 0.2);
    const material = drawn[0] as ShaderMaterial;
    expect(material.uniforms.uOp!.value).toBe(0);
    expect(material.uniforms.uStrength!.value).toBeCloseTo(0.2);
    stamp('remove', 0.9);
    expect(material.uniforms.uOp!.value).toBe(1);
    expect(material.uniforms.uStrength!.value).toBeCloseTo(0.9);
  });

  it('R53 a stamp passes its exposure to the shader, a stamp without one is a full stamp, and a bad exposure counts as none', () => {
    const { drawn, stamp } = setup();
    stamp('add', 0.5, 0.25);
    const material = drawn[0] as ShaderMaterial;
    expect(material.uniforms.uExposure!.value).toBe(0.25);
    stamp('add', 0.5);
    expect(material.uniforms.uExposure!.value).toBe(FULL_EXPOSURE);
    stamp('add', 0.5, -1);
    expect(material.uniforms.uExposure!.value).toBe(0);
    stamp('add', 0.5, Number.NaN);
    expect(material.uniforms.uExposure!.value).toBe(0);
  });

  it('R53 the stamp reads the stroke coverage and writes the new gain and coverage from the scratch into the maps and the coverage buffer', () => {
    const { drawn, stamp, coverageTarget, scratchTarget } = setup();
    stamp('add');
    const passes = drawn as ShaderMaterial[];
    const stamps = passes.filter((m) => m.uniforms.uCoverage !== undefined);
    const copies = passes.filter((m) => m.uniforms.uChannel !== undefined);
    expect(stamps.length).toBeGreaterThan(0);
    expect(passes).toHaveLength(stamps.length * 3); // per layer: the stamp, the gain copy, the coverage copy
    expect(stamps[0]!.uniforms.uCoverage!.value).toBe(coverageTarget.texture);
    expect(new Set(copies).size).toBe(1);
    expect(copies[0]!.uniforms.uSource!.value).toBe(scratchTarget.texture);
    expect(copies[0]!.uniforms.uChannel!.value).toBe(1); // the channel is read when drawn; the last one set stays on the material
  });
});

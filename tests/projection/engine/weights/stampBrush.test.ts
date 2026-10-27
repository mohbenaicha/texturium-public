import { DataArrayTexture, Mesh, ShaderMaterial, Vector4, type Material, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import type { CoreResources } from '../../../../src/projection/engine/reproject/buildCoreResources';
import type { BrushMaps } from '../../../../src/projection/engine/weights/brushMaps';
import { stampBrush, type BrushStamp } from '../../../../src/projection/engine/weights/stampBrush';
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
  const brush = {
    mapSizePx: MAP_SIZE,
    texture: new DataArrayTexture(),
    target: { scissor: new Vector4(), scissorTest: false },
    acquireScratch: () => ({ texture: new DataArrayTexture(), scissor: new Vector4(), scissorTest: false }),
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
  const stamp = (op: BrushStamp['op'], strength = 0.5): void =>
    void stampBrush(renderer, brush, core, { point: [0, 0, 0], radiusWorld: 0.3, hardness: 0.5, strength, op }, [true, true, false, false, false, false], [0.5, 0.5, 0.5, 0.5, 0.5, 0.5]);
  return { drawn, disposed, stamp };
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
});

import { Color, Mesh, type ShaderMaterial, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { dilateIslandBorders } from '../../../../src/projection/engine/reproject/dilateIslandBorders';
import dilateSource from '../../../../src/projection/engine/reproject/shaders/dilate.frag.glsl?raw';

function drawnWith(mode?: 'average' | 'pick'): ShaderMaterial {
  let drawn: ShaderMaterial | undefined;
  const renderer = {
    getRenderTarget: () => null,
    getClearColor: () => new Color(),
    getClearAlpha: () => 0,
    setRenderTarget: () => undefined,
    setClearColor: () => undefined,
    readRenderTargetPixels: () => undefined,
    render: (scene: { children: Mesh[] }) => {
      drawn = scene.children[0]!.material as ShaderMaterial;
    },
  } as unknown as WebGLRenderer;
  const result = dilateIslandBorders(renderer, new Uint8ClampedArray(4 * 4 * 4), 4, new AllocationLedger(), mode);
  expect(result.ok).toBe(true);
  return drawn!;
}

describe('dilateIslandBorders modes', () => {
  it('mask-mode R11 the default (colour) pass averages: pick is off', () => {
    expect(drawnWith().uniforms.uPick!.value).toBe(0);
    expect(drawnWith('average').uniforms.uPick!.value).toBe(0);
  });

  it('mask-mode R11 a mask bake dilates by picking the nearest filled neighbour', () => {
    expect(drawnWith('pick').uniforms.uPick!.value).toBe(1);
  });

  it('mask-mode R11 the shader keeps the lowest texel index on a tie by comparing strictly in index order, and the mean branch is still there', () => {
    expect(dilateSource).toMatch(/distanceSquared < nearest/);
    expect(dilateSource).toMatch(/sum \/ count/);
    expect(dilateSource.indexOf('for (int y')).toBeLessThan(dilateSource.indexOf('for (int x')); // rows then columns: index order
  });
});

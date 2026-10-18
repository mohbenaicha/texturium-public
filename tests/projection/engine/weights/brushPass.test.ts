import { Color, ShaderMaterial, Vector4 } from 'three';
import type { WebGLRenderTarget, WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { clearBrushLayer, renderBrushPass } from '../../../../src/projection/engine/weights/brushPass';

const PREVIOUS_TARGET = { name: 'caller target' };

// A renderer that records which target (with its layer and mip level) was set, and reports the caller's selection as active.
function createRecordingRenderer(options: { failRender?: boolean } = {}): { renderer: WebGLRenderer; targetCalls: unknown[][] } {
  const targetCalls: unknown[][] = [];
  const renderer = {
    getRenderTarget: () => PREVIOUS_TARGET,
    getActiveCubeFace: () => 3,
    getActiveMipmapLevel: () => 2,
    setRenderTarget: (...args: unknown[]) => targetCalls.push(args),
    render: () => {
      if (options.failRender) throw new Error('render failed');
    },
    getClearColor: (color: Color) => color.set(0.25, 0.5, 0.75),
    getClearAlpha: () => 0.5,
    setClearColor: () => undefined,
    clear: () => undefined,
  } as unknown as WebGLRenderer;
  return { renderer, targetCalls };
}

const fakeTarget = (): WebGLRenderTarget => ({ scissorTest: false, scissor: new Vector4() }) as unknown as WebGLRenderTarget;

describe('brushPass', () => {
  it('R24 renderBrushPass puts back the render target, array layer and mip level the caller had selected', () => {
    const { renderer, targetCalls } = createRecordingRenderer();
    renderBrushPass(renderer, fakeTarget(), 4, null, new ShaderMaterial());
    expect(targetCalls[0]![1]).toBe(4);
    expect(targetCalls.at(-1)).toEqual([PREVIOUS_TARGET, 3, 2]);
  });

  it('R24 renderBrushPass restores the caller selection also when the render throws', () => {
    const { renderer, targetCalls } = createRecordingRenderer({ failRender: true });
    expect(() => renderBrushPass(renderer, fakeTarget(), 1, null, new ShaderMaterial())).toThrow('render failed');
    expect(targetCalls.at(-1)).toEqual([PREVIOUS_TARGET, 3, 2]);
  });

  it('R27 clearBrushLayer puts back the render target, array layer and mip level the caller had selected', () => {
    const { renderer, targetCalls } = createRecordingRenderer();
    clearBrushLayer(renderer, fakeTarget(), 2, 1);
    expect(targetCalls[0]![1]).toBe(2);
    expect(targetCalls.at(-1)).toEqual([PREVIOUS_TARGET, 3, 2]);
  });
});

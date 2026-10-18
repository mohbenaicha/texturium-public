import type { Color, WebGLRenderer } from 'three';
import type { RigCameraRecord } from '../../src/projection/engine/rig/rigTypes';

export interface FakeRendererOptions {
  floatTargets?: boolean; // EXT_color_buffer_float present, default true
  contextLost?: boolean;
  throwOnRender?: number; // the 1-based render call that throws
  fillPixels?: (buffer: ArrayBufferView) => void; // what readRenderTargetPixels writes; nothing by default
}

export interface FakeRenderer {
  renderer: WebGLRenderer;
  renderCalls(): number;
}

// A renderer that records calls and draws nothing, for unit tests of engine code that only needs the renderer's API shape.
export function createFakeRenderer(options: FakeRendererOptions = {}): FakeRenderer {
  let renderCalls = 0;
  const renderer = {
    autoClear: true,
    extensions: { has: (name: string) => name === 'EXT_color_buffer_float' && (options.floatTargets ?? true) },
    getContext: () => ({ isContextLost: () => options.contextLost ?? false }),
    getRenderTarget: () => null,
    getClearColor: (target: Color) => target.set(0x000000),
    getClearAlpha: () => 0,
    setRenderTarget: () => undefined,
    setClearColor: () => undefined,
    clear: () => undefined,
    readRenderTargetPixels: (_target: unknown, _x: number, _y: number, _w: number, _h: number, buffer: ArrayBufferView) =>
      options.fillPixels?.(buffer),
    render: () => {
      renderCalls += 1;
      if (options.throwOnRender === renderCalls) throw new Error('render failed');
    },
  } as unknown as WebGLRenderer;
  return { renderer, renderCalls: () => renderCalls };
}

// An orthographic camera record looking at the origin from +Z.
export function createCameraRecord(id: string, role: 'core' | 'aux' = 'core'): RigCameraRecord {
  return {
    id,
    role,
    name: id,
    azimuthDeg: 0,
    elevationDeg: 0,
    frustum: { left: -1, right: 1, bottom: -1, top: 1, near: 1, far: 5 },
    position: [0, 0, 3],
    target: [0, 0, 0],
  };
}

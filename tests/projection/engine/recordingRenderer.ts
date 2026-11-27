import { Color, type WebGLRenderer } from 'three';

// What a caller of a pass had set before the pass ran.
export const CALLER_TARGET = { name: 'caller target' };
export const CALLER_CLEAR_HEX = '123456';
export const CALLER_CLEAR_ALPHA = 0.25;

export interface RecordingRendererOptions {
  autoClear?: boolean; // the caller's autoClear, default false
  throwOnRender?: boolean; // the first render call throws
  fill?: number; // every byte or float readRenderTargetPixels writes
}

export interface RecordingRenderer {
  renderer: WebGLRenderer;
  calls: string[]; // every state-changing and drawing call, in order
  state(): { target: unknown; clearHex: string; clearAlpha: number; autoClear: boolean };
}

export const CALLER_STATE = { target: CALLER_TARGET, clearHex: CALLER_CLEAR_HEX, clearAlpha: CALLER_CLEAR_ALPHA, autoClear: false };

// A renderer that holds the state a pass may change (target, clear colour and alpha, autoClear), logs the calls and draws nothing.
export function createRecordingRenderer(options: RecordingRendererOptions = {}): RecordingRenderer {
  const calls: string[] = [];
  const targets: unknown[] = [];
  let target: unknown = CALLER_TARGET;
  const clearColor = new Color(`#${CALLER_CLEAR_HEX}`);
  let clearAlpha = CALLER_CLEAR_ALPHA;
  const nameOf = (value: unknown): string => {
    if (value === CALLER_TARGET) return 'caller';
    if (!targets.includes(value)) targets.push(value);
    return `pass${targets.indexOf(value) + 1}`;
  };
  const renderer = {
    autoClear: options.autoClear ?? false,
    extensions: { has: () => true },
    capabilities: { maxTextureSize: 8192 },
    getContext: () => ({ isContextLost: () => false }),
    getRenderTarget: () => target,
    getClearColor: (out: Color) => out.copy(clearColor),
    getClearAlpha: () => clearAlpha,
    setRenderTarget: (next: unknown) => {
      target = next;
      calls.push(`target ${nameOf(next)}`);
    },
    setClearColor: (color: Color | number, alpha = 1) => {
      clearColor.set(color);
      clearAlpha = alpha;
      calls.push(`clearColor #${clearColor.getHexString()} ${alpha}`);
    },
    clear: () => void calls.push('clear'),
    render: () => {
      calls.push(`render autoClear=${renderer.autoClear}`);
      if (options.throwOnRender) throw new Error('render failed');
    },
    readRenderTargetPixels: (...args: unknown[]) => {
      calls.push('read');
      const buffer = args[5] as Uint8Array | Float32Array;
      if (options.fill !== undefined) buffer.fill(options.fill);
    },
  };
  return {
    renderer: renderer as unknown as WebGLRenderer,
    calls,
    state: () => ({ target, clearHex: clearColor.getHexString(), clearAlpha, autoClear: renderer.autoClear }),
  };
}

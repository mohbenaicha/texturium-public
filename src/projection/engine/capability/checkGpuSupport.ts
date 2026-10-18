import type { EngineError } from '../errors';

// Only the parts of the WebGL context and renderer the check reads, so it can be tested without a GPU.
export interface GpuContextProbe {
  readonly VERSION: number;
  readonly MAX_TEXTURE_SIZE: number;
  getParameter(pname: number): unknown;
  getExtension(name: string): unknown;
}

export interface GpuContextSource {
  getContext(): GpuContextProbe | null;
}

export type FloatTargets = 'ext' | 'depth-fallback' | 'none';

export interface GpuSupport {
  ok: boolean;
  floatTargets: FloatTargets;
  maxTextureSize: number;
  notes: string[];
  error?: EngineError;
}

function refuse(code: EngineError['code'], message: string, maxTextureSize: number, notes: string[]): GpuSupport {
  return { ok: false, floatTargets: 'none', maxTextureSize, notes, error: { code, message } };
}

// R37: WebGL2 plus float colour targets. Without EXT_color_buffer_float but with half-float targets
// (enough for the R16F and RGBA16F maps) depth is stored in a depth texture instead.
export function checkGpuSupport(renderer: GpuContextSource): GpuSupport {
  const gl = renderer.getContext();
  const version = gl ? String(gl.getParameter(gl.VERSION)) : '';
  if (!gl || !version.startsWith('WebGL 2')) {
    return refuse('webgl2-unsupported', 'This browser or GPU does not provide WebGL2.', 0, []);
  }
  const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE));
  if (gl.getExtension('EXT_color_buffer_float')) {
    return { ok: true, floatTargets: 'ext', maxTextureSize, notes: [] };
  }
  if (gl.getExtension('EXT_color_buffer_half_float')) {
    return {
      ok: true,
      floatTargets: 'depth-fallback',
      maxTextureSize,
      notes: ['EXT_color_buffer_float is missing: depth is stored in a depth texture and colour maps use half float.'],
    };
  }
  return refuse(
    'float-targets-missing',
    'This GPU cannot render to float textures, which projection mode needs.',
    maxTextureSize,
    ['Neither EXT_color_buffer_float nor EXT_color_buffer_half_float is available.'],
  );
}

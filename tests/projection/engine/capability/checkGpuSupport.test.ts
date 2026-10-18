import { describe, expect, it } from 'vitest';
import { checkGpuSupport } from '../../../../src/projection/engine/capability/checkGpuSupport';

const VERSION = 0x1f02;
const MAX_TEXTURE_SIZE = 0x0d33;

interface MockOptions {
  version?: string;
  extensions?: string[];
  maxTextureSize?: number;
}

function mockRenderer({ version = 'WebGL 2.0 (OpenGL ES 3.0)', extensions = [], maxTextureSize = 16384 }: MockOptions) {
  const gl = {
    VERSION,
    MAX_TEXTURE_SIZE,
    getParameter: (pname: number) => (pname === VERSION ? version : pname === MAX_TEXTURE_SIZE ? maxTextureSize : null),
    getExtension: (name: string) => (extensions.includes(name) ? {} : null),
  };
  return { getContext: () => gl };
}

describe('checkGpuSupport', () => {
  it('R37 accepts WebGL2 with EXT_color_buffer_float and reports the texture limit', () => {
    const support = checkGpuSupport(mockRenderer({ extensions: ['EXT_color_buffer_float'], maxTextureSize: 8192 }));
    expect(support.ok).toBe(true);
    expect(support.floatTargets).toBe('ext');
    expect(support.maxTextureSize).toBe(8192);
    expect(support.error).toBeUndefined();
  });

  it('R37 chooses the depth-texture fallback when only half-float colour targets exist', () => {
    const support = checkGpuSupport(mockRenderer({ extensions: ['EXT_color_buffer_half_float'] }));
    expect(support.ok).toBe(true);
    expect(support.floatTargets).toBe('depth-fallback');
    expect(support.notes.join(' ')).toMatch(/depth/i);
  });

  it('R37 refuses with float-targets-missing when no float colour target exists', () => {
    const support = checkGpuSupport(mockRenderer({ extensions: [] }));
    expect(support.ok).toBe(false);
    expect(support.floatTargets).toBe('none');
    expect(support.error?.code).toBe('float-targets-missing');
  });

  it('R37 refuses with webgl2-unsupported on a WebGL1 context', () => {
    const support = checkGpuSupport(
      mockRenderer({ version: 'WebGL 1.0 (OpenGL ES 2.0)', extensions: ['EXT_color_buffer_float'] }),
    );
    expect(support.ok).toBe(false);
    expect(support.error?.code).toBe('webgl2-unsupported');
    expect(support.maxTextureSize).toBe(0);
  });

  it('R37 refuses with webgl2-unsupported when the renderer has no context', () => {
    const support = checkGpuSupport({ getContext: () => null });
    expect(support.ok).toBe(false);
    expect(support.error?.code).toBe('webgl2-unsupported');
  });

  it('R37 never leaves the error code out when not ok', () => {
    for (const options of [{ extensions: [] }, { version: 'WebGL 1.0' }]) {
      const support = checkGpuSupport(mockRenderer(options));
      expect(support.ok).toBe(false);
      expect(support.error).toBeDefined();
      expect(support.error?.message.length).toBeGreaterThan(0);
    }
  });
});

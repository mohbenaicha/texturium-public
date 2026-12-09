import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDeviceMaxTextureSize } from '../../src/app/readDeviceMaxTextureSize';

const stubCanvas = (gl: unknown): void => {
  vi.stubGlobal('OffscreenCanvas', class {
    getContext(): unknown {
      return gl;
    }
  });
};

describe('readDeviceMaxTextureSize (projects R18)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('projects R18 answers what the device says and releases the context', () => {
    const loseContext = vi.fn();
    stubCanvas({ MAX_TEXTURE_SIZE: 1, getParameter: () => 16384, getExtension: () => ({ loseContext }) });
    expect(readDeviceMaxTextureSize()).toBe(16384);
    expect(loseContext).toHaveBeenCalledOnce();
  });

  it('projects R18 assumes 4096 when no context can be opened', () => {
    stubCanvas(null);
    expect(readDeviceMaxTextureSize()).toBe(4096);
    vi.stubGlobal('OffscreenCanvas', undefined);
    expect(readDeviceMaxTextureSize()).toBe(4096);
  });
});

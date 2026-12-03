import { describe, expect, it } from 'vitest';
import { assertContextAlive } from '../../../../src/projection/engine/weights/bandedPixelRead';

describe('assertContextAlive', () => {
  it('engine R70 a lost context throws, so its empty answers never pass for pixels', () => {
    expect(() => assertContextAlive({ isContextLost: () => true })).toThrow();
    expect(() => assertContextAlive({ isContextLost: () => false })).not.toThrow();
  });
});

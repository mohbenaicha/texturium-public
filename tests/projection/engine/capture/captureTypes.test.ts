import { describe, expect, it } from 'vitest';
import { SNAPSHOT_BACKGROUND } from '../../../../src/projection/engine/capture/captureTypes';

describe('captureTypes', () => {
  it('engine R49 the snapshot background is the uniform opaque grey 0x303030 the padding around each tile uses', () => {
    expect(SNAPSHOT_BACKGROUND).toBe(0x303030);
    const red = (SNAPSHOT_BACKGROUND >> 16) & 0xff;
    const green = (SNAPSHOT_BACKGROUND >> 8) & 0xff;
    const blue = SNAPSHOT_BACKGROUND & 0xff;
    expect(new Set([red, green, blue]).size).toBe(1);
  });
});

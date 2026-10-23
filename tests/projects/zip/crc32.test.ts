import { describe, expect, it } from 'vitest';
import { updateCrc32 } from '../../../src/projects/zip/crc32';

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

describe('updateCrc32', () => {
  it('projects R12 gives the standard CRC-32 of "123456789"', () => {
    expect(updateCrc32(0, ascii('123456789'))).toBe(0xcbf43926);
  });

  it('projects R12 an empty input leaves the running value as it was', () => {
    expect(updateCrc32(0, new Uint8Array(0))).toBe(0);
    expect(updateCrc32(0xcbf43926, new Uint8Array(0))).toBe(0xcbf43926);
  });

  it('projects R12 chunks in any split give the CRC of the whole', () => {
    const whole = ascii('The quick brown fox jumps over the lazy dog');
    for (const cut of [1, 7, 20, 43]) expect(updateCrc32(updateCrc32(0, whole.subarray(0, cut)), whole.subarray(cut))).toBe(0x414fa339);
  });

  it('projects R12 one changed byte changes the CRC', () => {
    const bytes = ascii('some model bytes');
    const changed = bytes.slice();
    changed[changed.length - 1] = changed[changed.length - 1]! ^ 0xff;
    expect(updateCrc32(0, changed)).not.toBe(updateCrc32(0, bytes));
  });
});

import { describe, expect, it } from 'vitest';
import { parseMergeDistance } from '../../../src/meshEdit/model/parseMergeDistance';

describe('R19 the Merge distance field', () => {
  it('R19 reads numbers from 0 to 10, with a point or a comma', () => {
    expect(parseMergeDistance('0.001')).toBe(0.001);
    expect(parseMergeDistance(' 0,5 ')).toBe(0.5);
    expect(parseMergeDistance('0')).toBe(0);
    expect(parseMergeDistance('10')).toBe(10);
    expect(parseMergeDistance('.25')).toBe(0.25);
  });

  it('R19 refuses anything else', () => {
    for (const text of ['', ' ', 'abc', '-1', '10.01', '1e-3', '1.2.3', 'Infinity', '0x10']) expect(parseMergeDistance(text)).toBeNull();
  });
});

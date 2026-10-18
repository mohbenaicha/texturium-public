import { describe, expect, it } from 'vitest';
import { AllocationLedger, bytesForTexture } from '../../../../src/projection/engine/budget/allocationLedger';

const MIB = 1024 * 1024;

describe('bytesForTexture', () => {
  it('R35 counts one byte per texel for an R8 reach map array (6 * t^2)', () => {
    expect(bytesForTexture({ width: 768, height: 768, layers: 6, format: 'R8' })).toBe(6 * 768 * 768);
  });

  it('R35 counts R32F depth, R16F brush and RGBA16F aux base by their texel size', () => {
    expect(bytesForTexture({ width: 768, height: 768, layers: 6, format: 'R32F' })).toBe(6 * 768 * 768 * 4);
    expect(bytesForTexture({ width: 768, height: 768, layers: 6, format: 'R16F' })).toBe(6 * 768 * 768 * 2);
    expect(bytesForTexture({ width: 2048, height: 2048, format: 'RGBA16F' })).toBe(2048 * 2048 * 8);
  });

  it('R35 adds every mip level for a mipmapped RGBA8 atlas', () => {
    // (4^12 - 1) / 3 texels over 12 levels for 2048 x 2048, 4 bytes each
    expect(bytesForTexture({ width: 2048, height: 2048, format: 'RGBA8', mips: true })).toBe(5592405 * 4);
  });

  it('R35 clamps mip levels at one texel for non-square textures', () => {
    // 4 x 1: levels 4x1, 2x1, 1x1 = 7 texels
    expect(bytesForTexture({ width: 4, height: 1, format: 'R8', mips: true })).toBe(7);
  });

  it('R35 rejects zero or fractional sizes', () => {
    expect(() => bytesForTexture({ width: 0, height: 4, format: 'R8' })).toThrow(RangeError);
    expect(() => bytesForTexture({ width: 4, height: 2.5, format: 'R8' })).toThrow(RangeError);
    expect(() => bytesForTexture({ width: 4, height: 4, layers: 0, format: 'R8' })).toThrow(RangeError);
  });
});

describe('AllocationLedger', () => {
  it('R35 totals the resident list: atlas, depth, reach, brush and aux base', () => {
    const ledger = new AllocationLedger();
    ledger.track('atlas', { width: 2048, height: 2048, format: 'RGBA8', mips: true });
    ledger.track('depth', { width: 512, height: 512, layers: 6, format: 'R32F' });
    ledger.track('reach', { width: 512, height: 512, layers: 6, format: 'R8' });
    ledger.track('brush', { width: 512, height: 512, layers: 6, format: 'R16F' });
    ledger.track('auxBase', { width: 2048, height: 2048, format: 'RGBA16F' });
    const expected =
      5592405 * 4 + 6 * 512 * 512 * 4 + 6 * 512 * 512 + 6 * 512 * 512 * 2 + 2048 * 2048 * 8;
    expect(ledger.totalBytes).toBe(expected);
    expect(ledger.totalMiB).toBeCloseTo(expected / MIB, 6);
    expect(ledger.entries().map((entry) => entry.name)).toEqual(['atlas', 'depth', 'reach', 'brush', 'auxBase']);
  });

  it('R34 clear frees every entry to zero and keeps the peak', () => {
    const ledger = new AllocationLedger();
    ledger.track('depth', { width: 512, height: 512, layers: 6, format: 'R32F' });
    ledger.trackBytes('indexBuffer', 1000);
    const peak = ledger.totalBytes;
    ledger.clear();
    expect(ledger.totalBytes).toBe(0);
    expect(ledger.entries()).toEqual([]);
    expect(ledger.peakBytes).toBe(peak);
  });

  it('R36 untrack releases a transient allocation and the total drops', () => {
    const ledger = new AllocationLedger();
    ledger.track('auxBase', { width: 256, height: 256, format: 'RGBA16F' });
    ledger.track('bakeOutput', { width: 1024, height: 1024, format: 'RGBA8' });
    const withBake = ledger.totalBytes;
    expect(ledger.untrack('bakeOutput')).toBe(true);
    expect(ledger.totalBytes).toBe(withBake - 1024 * 1024 * 4);
    expect(ledger.peakBytes).toBe(withBake);
  });

  it('R34 untrack of an unknown name changes nothing and reports false', () => {
    const ledger = new AllocationLedger();
    ledger.trackBytes('indexBuffer', 100);
    expect(ledger.untrack('missing')).toBe(false);
    expect(ledger.totalBytes).toBe(100);
  });

  it('R34 refuses to track the same name twice', () => {
    const ledger = new AllocationLedger();
    ledger.track('depth', { width: 8, height: 8, format: 'R32F' });
    expect(() => ledger.track('depth', { width: 8, height: 8, format: 'R32F' })).toThrow(/depth/);
    expect(ledger.totalBytes).toBe(8 * 8 * 4);
  });

  it('R35 keeps the note and format on each entry', () => {
    const ledger = new AllocationLedger();
    ledger.track('reach', { width: 4, height: 4, layers: 6, format: 'R8' }, 'per layer, R44');
    expect(ledger.entries()[0]).toEqual({ name: 'reach', bytes: 96, format: 'R8', note: 'per layer, R44' });
  });

  it('R35 reports whether a further allocation would pass a budget', () => {
    const ledger = new AllocationLedger();
    ledger.trackBytes('a', 70 * MIB);
    expect(ledger.wouldExceed(10 * MIB, 80 * MIB)).toBe(false);
    expect(ledger.wouldExceed(10 * MIB + 1, 80 * MIB)).toBe(true);
  });
});

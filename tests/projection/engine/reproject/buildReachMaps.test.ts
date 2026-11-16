import { RedFormat, UnsignedByteType } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger } from '../../../../src/projection/engine/budget/allocationLedger';
import { buildReachMaps } from '../../../../src/projection/engine/reproject/buildReachMaps';

describe('buildReachMaps', () => {
  it('R44 builds one 8-bit reach map per layer, and the ledger records 6*t^2 bytes', () => {
    const t = 64;
    const ledger = new AllocationLedger();
    const layers = Array.from({ length: 6 }, () => new Float32Array(t * t).fill(0.5));
    const maps = buildReachMaps(layers, t, ledger);
    expect(maps.image.depth).toBe(6);
    expect(maps.image.width).toBe(t);
    expect((maps.image.data as Uint8Array).length).toBe(6 * t * t);
    expect(maps.format).toBe(RedFormat);
    expect(maps.type).toBe(UnsignedByteType);
    expect(ledger.entries().find((entry) => entry.name === 'reach maps')?.bytes).toBe(6 * t * t);
  });

  it('R44 keeps each layer separate: a layer of all background stays at reach 1 (nothing is 0) while the others hold the cap', () => {
    const t = 64;
    const layers = Array.from({ length: 6 }, (_, i) => new Float32Array(t * t).fill(i === 2 ? 1 : 0.5));
    const data = buildReachMaps(layers, t, new AllocationLedger()).image.data as Uint8Array;
    const layerMax = (layer: number) => Math.max(...Array.from(data.subarray(layer * t * t, (layer + 1) * t * t)));
    expect(layerMax(2)).toBe(1);
    expect(layerMax(0)).toBe(255);
  });
});

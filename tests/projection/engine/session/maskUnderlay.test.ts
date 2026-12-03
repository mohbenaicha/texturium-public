import { LinearFilter, SRGBColorSpace } from 'three';
import { describe, expect, it } from 'vitest';
import { AllocationLedger, bytesForTexture } from '../../../../src/projection/engine/budget/allocationLedger';
import { createUnderlayTexture, trackUnderlay, UNDERLAY_LEDGER_NAME } from '../../../../src/projection/engine/session/maskUnderlay';

const bitmap = (width: number, height: number): ImageBitmap => ({ width, height, close: () => undefined }) as unknown as ImageBitmap;

describe('createUnderlayTexture', () => {
  it('mask-mode R9 the underlay is an sRGB texture, filtered linear, without mipmaps, not flipped (it is sampled in UV)', () => {
    const texture = createUnderlayTexture(bitmap(1024, 512), 8192)!;
    expect(texture.colorSpace).toBe(SRGBColorSpace);
    expect([texture.minFilter, texture.magFilter, texture.generateMipmaps, texture.flipY]).toEqual([LinearFilter, LinearFilter, false, false]);
  });

  it('mask-mode R9 a picture larger than 8192 on a side is refused, so the opacity control stays off', () => {
    expect(createUnderlayTexture(bitmap(8192, 8192), 16384)).not.toBeNull(); // projects R18: an 8K project's albedo
    expect(createUnderlayTexture(bitmap(8193, 100), 16384)).toBeNull();
  });

  it('mask-mode R9 a picture larger than the GPU texture limit is refused', () => {
    expect(createUnderlayTexture(bitmap(2048, 2048), 1024)).toBeNull();
  });
});

describe('trackUnderlay', () => {
  it('mask-mode R9 the underlay is counted in the allocation ledger as RGBA8 without mips (engine R34)', () => {
    const ledger = new AllocationLedger();
    trackUnderlay(ledger, bitmap(2048, 1024));
    expect(ledger.entries()).toEqual([expect.objectContaining({ name: UNDERLAY_LEDGER_NAME, bytes: bytesForTexture({ width: 2048, height: 1024, format: 'RGBA8' }) })]);
  });
});

import { describe, expect, it } from 'vitest';
import { estimateImageCost } from '../../../../src/materialgen/generation/cost/estimateImageCost';

const square = (side: number) => ({ width: side, height: side });

describe('estimateImageCost for Nano Banana 3 (R56)', () => {
  it('R56 1K, 2K and 4K take the printed per-image prices of the Standard tier', () => {
    expect(estimateImageCost({ modelId: 'gemini-nano-banana-3', resolutionKey: '1K', quality: 'minimal', canvas: square(1024) })).toBeCloseTo(0.0336, 6);
    expect(estimateImageCost({ modelId: 'gemini-nano-banana-3', resolutionKey: '2K', quality: 'minimal', canvas: square(2048) })).toBeCloseTo(0.0504, 6);
    expect(estimateImageCost({ modelId: 'gemini-nano-banana-3', resolutionKey: '4K', quality: 'minimal', canvas: square(4096) })).toBeCloseTo(0.1134, 6);
  });

  it('R56 8K is $0.3402, the printed price (11,340 tokens at $30 per million)', () => {
    expect(estimateImageCost({ modelId: 'gemini-nano-banana-3', resolutionKey: '8K', quality: 'minimal', canvas: square(8192) })).toBeCloseTo(0.3402, 6);
  });
});

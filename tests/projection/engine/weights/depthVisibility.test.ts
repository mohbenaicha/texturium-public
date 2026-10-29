import { describe, expect, it } from 'vitest';
import { computeDepthVisibility } from '../../../../src/projection/engine/weights/depthVisibility';

// Texel order: [x0y0, x1y0, x0y1, x1y1]; f is the point's position between texel centres, 0-1 in x and y.
describe('engine R14 soft depth test', () => {
  it('R14: all four texels passing gives full visibility', () => {
    expect(computeDepthVisibility([0.5, 0.5, 0.5, 0.5], 0.4, 0.01, [0.3, 0.7])).toBe(1);
  });

  it('R14: no texel passing gives no visibility', () => {
    expect(computeDepthVisibility([0.1, 0.1, 0.1, 0.1], 0.4, 0.01, [0.3, 0.7])).toBe(0);
  });

  it('R14: a texel passes when the depth is within the bias of the stored depth', () => {
    expect(computeDepthVisibility([0.395, 0.395, 0.395, 0.395], 0.4, 0.01, [0.5, 0.5])).toBe(1);
    expect(computeDepthVisibility([0.385, 0.385, 0.385, 0.385], 0.4, 0.01, [0.5, 0.5])).toBe(0);
  });

  it('R14: the share follows the bilinear weights of the passing texels', () => {
    // Only the right-hand column passes: the share is the x fraction, whatever y is.
    expect(computeDepthVisibility([0.1, 0.5, 0.1, 0.5], 0.4, 0.01, [0.25, 0.9])).toBeCloseTo(0.25, 6);
    // Only the top-left texel passes: weight (1 - fx)(1 - fy).
    expect(computeDepthVisibility([0.5, 0.1, 0.1, 0.1], 0.4, 0.01, [0.5, 0.5])).toBeCloseTo(0.25, 6);
  });

  it('R14: the share rises smoothly from 0 to 1 as the point moves across a depth step', () => {
    let previous = -1;
    for (let fx = 0; fx <= 1; fx += 0.1) {
      const share = computeDepthVisibility([0.1, 0.5, 0.1, 0.5], 0.4, 0.01, [fx, 0.5]);
      expect(share).toBeGreaterThanOrEqual(previous);
      previous = share;
    }
    expect(previous).toBeCloseTo(1, 6);
  });
});

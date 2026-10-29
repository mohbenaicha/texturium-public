import { describe, expect, it } from 'vitest';
import { edgeTaper } from '../../../../src/projection/engine/weights/edgeTaper';

const WIDTH = 160;

describe('edgeTaper', () => {
  it('R13 is 0 at the layer edge and 1 from the taper width inward', () => {
    expect(edgeTaper(0, WIDTH)).toBe(0);
    expect(edgeTaper(WIDTH, WIDTH)).toBe(1);
    expect(edgeTaper(WIDTH * 3, WIDTH)).toBe(1);
  });

  it('R13 rises smoothly and never falls as the distance from the edge grows', () => {
    let previous = 0;
    for (let reach = 0; reach <= WIDTH; reach += 4) {
      const value = edgeTaper(reach, WIDTH);
      expect(value).toBeGreaterThanOrEqual(previous);
      previous = value;
    }
    expect(edgeTaper(WIDTH / 2, WIDTH)).toBeCloseTo(0.5, 12);
  });

  it('R13 stays above 0 for the smallest valid reach (1 px), so a texel only one layer sees still gets colour', () => {
    expect(edgeTaper(1, WIDTH)).toBeGreaterThan(0);
  });
});

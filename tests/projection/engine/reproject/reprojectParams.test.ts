import { describe, expect, it } from 'vitest';
import {
  DEPTH_SLOPE_FACTOR,
  SHARPNESS_EXPONENT,
  computeTaperWidthPx,
} from '../../../../src/projection/engine/reproject/reprojectParams';

describe('reprojectParams', () => {
  it('R21 the default sharpness exponent is 1', () => {
    expect(SHARPNESS_EXPONENT).toBe(1);
  });

  it('R14 the slope term is 4 depth-map texels', () => {
    expect(DEPTH_SLOPE_FACTOR).toBe(4);
  });

  it('R13 the taper width is 0.2 of the depth-map side', () => {
    expect(computeTaperWidthPx(819)).toBe(164);
    expect(computeTaperWidthPx(410)).toBe(82);
  });

  it('R13 the taper width never exceeds the 255 px the reach map can store', () => {
    expect(computeTaperWidthPx(1638)).toBe(255);
    expect(computeTaperWidthPx(4096)).toBe(255);
  });
});

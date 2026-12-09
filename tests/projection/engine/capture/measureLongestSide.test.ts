import { BufferGeometry, Float32BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { measureLongestSide } from '../../../../src/projection/engine/capture/measureLongestSide';

describe('measureLongestSide', () => {
  it('engine R10 gives the longest side of the bounding box, and 0 without positions', () => {
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, 0, 0, 1, 5, 0, 0, 1, 2], 3));
    expect(measureLongestSide(geometry)).toBe(5);
    expect(measureLongestSide(new BufferGeometry())).toBe(0);
  });
});

import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { computeDepthRange } from '../../../../src/projection/engine/capture/computeDepthRange';

const geometryOf = (points: number[][]): BufferGeometry => {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points.flat()), 3));
  return geometry;
};

describe('computeDepthRange', () => {
  const points = [
    [0, 0, 0],
    [1, 2, -3],
    [-1, 0.5, 4],
  ];

  it('engine R10 the range is the smallest and largest distance of the vertices along the line from position to target', () => {
    const range = computeDepthRange(geometryOf(points), { position: [0, 0, 10], target: [0, 0, 0] });
    expect(range.near).toBeCloseTo(6, 5); // the vertex at z = 4 is nearest to a camera looking down -z from z = 10
    expect(range.far).toBeCloseTo(13, 5); // the vertex at z = -3 is farthest
  });

  it('engine R10 the range follows the camera: looking along -x measures along x', () => {
    const range = computeDepthRange(geometryOf(points), { position: [5, 0, 0], target: [0, 0, 0] });
    expect(range.near).toBeCloseTo(4, 5);
    expect(range.far).toBeCloseTo(6, 5);
  });

  it('engine R10 the target only gives the direction: a farther target does not change the range', () => {
    const near = computeDepthRange(geometryOf(points), { position: [0, 0, 10], target: [0, 0, 9] });
    const far = computeDepthRange(geometryOf(points), { position: [0, 0, 10], target: [0, 0, -100] });
    expect(near).toEqual(far);
  });

  it('engine R10 a model with a single depth gives equal values', () => {
    const range = computeDepthRange(geometryOf([[0, 0, 1], [3, 5, 1]]), { position: [0, 0, 10], target: [0, 0, 0] });
    expect(range.near).toBeCloseTo(range.far, 6);
  });
});

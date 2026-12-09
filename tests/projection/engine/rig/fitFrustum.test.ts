import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCandidates } from '../../../../src/projection/engine/rig/buildCandidates';
import { fitFrustumToPixelBounds } from '../../../../src/projection/engine/rig/fitFrustum';

const bounds = { center: new Vector3(0, 0, 0), radius: 1 };

describe('fitFrustumToPixelBounds', () => {
  it('R4 a silhouette filling a centred square shrinks the frustum around it with a 4% margin', () => {
    const camera = buildCandidates(bounds, false)[0]!;
    // 1000 px render covering [-half, half]; silhouette occupies pixels 250..749 (half of the width).
    const fitted = fitFrustumToPixelBounds(camera, { minX: 250, minY: 250, maxX: 749, maxY: 749 }, 1000);
    expect(fitted.half).toBeCloseTo(camera.half * 0.5 * 1.04, 6);
    expect(fitted.position.distanceTo(camera.position)).toBeLessThan(1e-6);
  });

  it('R4 an off-centre silhouette moves the camera along its right and up axes to centre on it', () => {
    const camera = buildCandidates(bounds, false)[0]!;
    const fitted = fitFrustumToPixelBounds(camera, { minX: 500, minY: 0, maxX: 999, maxY: 499 }, 1000);
    const shift = fitted.position.clone().sub(camera.position);
    expect(shift.dot(camera.right)).toBeCloseTo(camera.half * 0.5, 4);
    expect(shift.dot(camera.up)).toBeCloseTo(-camera.half * 0.5, 4);
    expect(shift.dot(camera.direction)).toBeCloseTo(0, 6);
  });

  it('R4 the frustum stays square and encloses the whole silhouette box', () => {
    const camera = buildCandidates(bounds, false)[2]!;
    const box = { minX: 100, minY: 300, maxX: 899, maxY: 599 }; // wider than tall
    const fitted = fitFrustumToPixelBounds(camera, box, 1000);
    const widthWorld = ((box.maxX + 1 - box.minX) / 1000) * 2 * camera.half;
    expect(fitted.half * 2).toBeGreaterThanOrEqual(widthWorld);
  });

  it('bas-relief R4 a relief view keeps its axis and sizes half to the largest silhouette bound', () => {
    const camera = { ...buildCandidates(bounds, false)[0]!, relief: { planeDistance: 2, shrinkPerUnit: 0.2 } };
    // Off-centre: x from 0 to +half, y from -half/2 to 0. The largest bound is +half on x.
    const fitted = fitFrustumToPixelBounds(camera, { minX: 500, minY: 250, maxX: 999, maxY: 499 }, 1000);
    expect(fitted.position.toArray()).toEqual(camera.position.toArray());
    expect(fitted.target.toArray()).toEqual(camera.target.toArray());
    expect(fitted.half).toBeCloseTo(camera.half * 1.04, 9);
    expect(fitted.relief).toEqual(camera.relief);
  });

  it('R4 does not mutate the camera it was given', () => {
    const camera = buildCandidates(bounds, false)[0]!;
    const before = camera.half;
    fitFrustumToPixelBounds(camera, { minX: 250, minY: 250, maxX: 749, maxY: 749 }, 1000);
    expect(camera.half).toBe(before);
  });

  const framedFront = () => ({ ...buildCandidates(bounds, false)[0]!, framed: true });
  const shiftOf = (fitted: { position: Vector3 }, camera: { position: Vector3; right: Vector3; up: Vector3 }) => {
    const shift = fitted.position.clone().sub(camera.position);
    return [shift.dot(camera.right), shift.dot(camera.up)];
  };

  it('custom-cameras R10 a framed view whose model fills the square keeps the framed square', () => {
    const camera = framedFront();
    const fitted = fitFrustumToPixelBounds(camera, { minX: 0, minY: 0, maxX: 999, maxY: 999 }, 1000);
    expect(fitted.half).toBe(camera.half);
    expect(shiftOf(fitted, camera)).toEqual([expect.closeTo(0, 12), expect.closeTo(0, 12)]);
  });

  it('custom-cameras R10 a small silhouette inside the framed square is tightened and centred as usual', () => {
    const camera = framedFront();
    const box = { minX: 600, minY: 400, maxX: 799, maxY: 599 };
    expect(fitFrustumToPixelBounds(camera, box, 1000)).toEqual({ ...fitFrustumToPixelBounds({ ...camera, framed: false }, box, 1000), framed: true });
  });

  it('custom-cameras R10 a silhouette at the edge is centred only as far as the framed square allows', () => {
    const camera = framedFront();
    // The right half of the width, bottom quarter: without the frame the margin would push the square past the right and bottom edges.
    const fitted = fitFrustumToPixelBounds(camera, { minX: 500, minY: 0, maxX: 999, maxY: 249 }, 1000);
    expect(fitted.half).toBeCloseTo(camera.half * 0.5 * 1.04, 9);
    const [right, up] = shiftOf(fitted, camera);
    expect(right).toBeCloseTo(camera.half - fitted.half, 9);
    expect(up).toBeCloseTo(-(camera.half - fitted.half), 9);
    expect(fitted.target.clone().sub(camera.target).distanceTo(fitted.position.clone().sub(camera.position))).toBeLessThan(1e-9);
  });

  it('custom-cameras R10 a framed relief view does not move and never grows past the framed half', () => {
    const camera = { ...framedFront(), relief: { planeDistance: 2, shrinkPerUnit: 0.2 } };
    const whole = fitFrustumToPixelBounds(camera, { minX: 0, minY: 0, maxX: 999, maxY: 999 }, 1000);
    expect(whole.half).toBe(camera.half);
    expect(whole.position.toArray()).toEqual(camera.position.toArray());
    const corner = fitFrustumToPixelBounds(camera, { minX: 500, minY: 500, maxX: 749, maxY: 749 }, 1000);
    expect(corner.half).toBeCloseTo(camera.half * 0.5 * 1.04, 9);
    expect(corner.position.toArray()).toEqual(camera.position.toArray());
  });
});

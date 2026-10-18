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

  it('R4 does not mutate the camera it was given', () => {
    const camera = buildCandidates(bounds, false)[0]!;
    const before = camera.half;
    fitFrustumToPixelBounds(camera, { minX: 250, minY: 250, maxX: 749, maxY: 749 }, 1000);
    expect(camera.half).toBe(before);
  });
});

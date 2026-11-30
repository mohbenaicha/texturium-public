import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCandidates } from '../../../../src/projection/engine/rig/buildCandidates';
import { applyReliefFit, computeReliefFit, isUsableDepthMultiple, RELIEF_VIEWS } from '../../../../src/projection/engine/rig/reliefViews';
import { createCandidateViewCamera } from '../../../../src/projection/engine/rig/viewProjection';

const lateralScaleAt = (fit: { planeDistance: number; shrinkPerUnit: number }, depth: number): number => 1 - fit.shrinkPerUnit * (depth - fit.planeDistance);

// A square plate in the z = 0 plane with its corners at distance 1 from the centre.
function plate(): BufferGeometry {
  const s = Math.SQRT1_2;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([-s, -s, 0, s, -s, 0, s, s, 0, -s, -s, 0, s, s, 0, -s, s, 0]), 3));
  return geometry;
}

describe('bas-relief R1 the flag', () => {
  it('R1 ships off, with depth multiple 2', () => {
    expect(RELIEF_VIEWS).toEqual({ enabled: false, depthMultiple: 2 });
  });

  it('R1 a depth multiple is usable from 4/3 up, and only when finite', () => {
    for (const value of [4 / 3, 2, 10]) expect(isUsableDepthMultiple(value), String(value)).toBe(true);
    for (const value of [1.33, 1, 0, -2, Number.NaN, Number.POSITIVE_INFINITY]) expect(isUsableDepthMultiple(value), String(value)).toBe(false);
  });
});

describe('bas-relief R3 computeReliefFit', () => {
  it('R3 places the plane just in front of the model and converges depth multiple times its depth behind it', () => {
    const fit = computeReliefFit({ near: 2, far: 4 }, 1, 2);
    expect(fit.near).toBeCloseTo(1.96, 12);
    expect(fit.planeDistance).toBe(fit.near);
    expect(fit.far).toBeCloseTo(4.04, 12);
    expect(fit.shrinkPerUnit).toBeCloseTo(1 / (2 * 1.04 * 2), 12);
  });

  it('R3 a flat model keeps a depth of 0.05 radius and a convergence length of at least the radius', () => {
    const fit = computeReliefFit({ near: 3, far: 3 }, 1, 2);
    expect(fit.near).toBeCloseTo(2.999, 12);
    expect(fit.far).toBeCloseTo(3.051, 12);
    expect(fit.shrinkPerUnit).toBeCloseTo(1 / (2 * 1.04), 12);
  });

  it('R3 the lateral scale at far never falls below 1 - 1/depthMultiple', () => {
    for (const multiple of [4 / 3, 2, 5]) {
      for (const far of [3, 3.01, 3.5, 4, 5]) {
        const fit = computeReliefFit({ near: 3, far }, 1, multiple);
        expect(lateralScaleAt(fit, fit.far), `${multiple} ${far}`).toBeGreaterThanOrEqual(1 - 1 / multiple - 1e-12);
      }
    }
  });

  it('R3 no ray to a flat model seen face on is more than 30 degrees off the axis', () => {
    const fit = computeReliefFit({ near: 3, far: 3 }, 1, 2);
    const tangent = (fit.shrinkPerUnit * 1) / lateralScaleAt(fit, 3);
    expect((Math.atan(tangent) * 180) / Math.PI).toBeLessThanOrEqual(30);
  });
});

describe('bas-relief applyReliefFit', () => {
  const front = buildCandidates({ center: new Vector3(), radius: 1 }, false)[0]!;

  it('R2 R3 gives the candidate the fit values of the model depths along its view', () => {
    const fitted = applyReliefFit(front, plate(), 1, 2);
    const fit = computeReliefFit({ near: 3, far: 3 }, 1, 2);
    expect(fitted.relief!.planeDistance).toBeCloseTo(fit.planeDistance, 6);
    expect(fitted.relief!.shrinkPerUnit).toBeCloseTo(fit.shrinkPerUnit, 6);
    expect(fitted.near).toBeCloseTo(fit.near, 6);
    expect(fitted.far).toBeCloseTo(fit.far, 6);
  });

  it('R3 the view of a flat model seen face on covers it, corners included', () => {
    const fitted = applyReliefFit(front, plate(), 1, 2);
    const camera = createCandidateViewCamera(fitted);
    camera.updateMatrixWorld(true);
    const positions = plate().getAttribute('position');
    for (let index = 0; index < positions.count; index++) {
      const ndc = new Vector3().fromBufferAttribute(positions, index).project(camera);
      expect(Math.max(Math.abs(ndc.x), Math.abs(ndc.y), Math.abs(ndc.z)), String(index)).toBeLessThan(1);
    }
  });

  it('R4 starts wide enough for the far side and does not move the axis', () => {
    const fitted = applyReliefFit(front, plate(), 1, 2);
    expect(fitted.half).toBeCloseTo((1.02 * 1) / lateralScaleAt(fitted.relief!, fitted.far), 9);
    expect(fitted.position.toArray()).toEqual(front.position.toArray());
    expect(front.relief).toBeUndefined();
    expect(front.half).toBe(1.02);
  });

  it('custom-cameras R10 a framed view takes its relief and keeps the framed half', () => {
    const fitted = applyReliefFit({ ...front, framed: true, half: 0.4 }, plate(), 1, 2);
    expect(fitted.relief).toBeDefined();
    expect(fitted.half).toBe(0.4);
  });
});

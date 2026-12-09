import { OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCandidates } from '../../../../src/projection/engine/rig/buildCandidates';
import type { CandidateCamera, RigCameraRecord } from '../../../../src/projection/engine/rig/rigTypes';
import {
  computeLateralScale,
  computeLateralScaleAtDepth,
  computeViewRay,
  computeViewUpHint,
  createCandidateViewCamera,
  createViewCamera,
  projectToViewImage,
  readViewBasis,
} from '../../../../src/projection/engine/rig/viewProjection';
import { createCameraRecord } from '../../../support/fakeRenderer';

// The front core camera: 3 units out along +Z, looking at the origin.
function frontCandidate(overrides: Partial<CandidateCamera> = {}): CandidateCamera {
  return {
    name: 'Front',
    role: 'core',
    layerIndex: 0,
    azimuthDeg: 0,
    elevationDeg: 0,
    position: new Vector3(0, 0, 3),
    target: new Vector3(0, 0, 0),
    direction: new Vector3(0, 0, 1),
    right: new Vector3(1, 0, 0),
    up: new Vector3(0, 1, 0),
    half: 1.5,
    near: 0.1,
    far: 10,
    ...overrides,
  };
}

const recordOf = (candidate: CandidateCamera): RigCameraRecord => ({
  ...createCameraRecord('view'),
  azimuthDeg: candidate.azimuthDeg,
  elevationDeg: candidate.elevationDeg,
  frustum: { left: -candidate.half, right: candidate.half, bottom: -candidate.half, top: candidate.half, near: candidate.near, far: candidate.far },
  position: candidate.position.toArray() as [number, number, number],
  target: candidate.target.toArray() as [number, number, number],
});

// Without relief both builders give orthographic cameras.
const orthoViewCamera = (...args: Parameters<typeof createViewCamera>) => createViewCamera(...args) as OrthographicCamera;
const orthoCandidateCamera = (candidate: CandidateCamera) => createCandidateViewCamera(candidate) as OrthographicCamera;

const lookOf = (camera: { quaternion: Parameters<Vector3['applyQuaternion']>[0] }, axis: [number, number, number]) =>
  new Vector3(...axis).applyQuaternion(camera.quaternion);

describe('view-projection R1 createViewCamera', () => {
  it('R1 without a window the camera sees the whole square frustum', () => {
    const camera = orthoViewCamera(createCameraRecord('core-0'));
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-1, 1, 1, -1]);
  });

  it('R1 a window is a part of the square with the origin at the top left', () => {
    const camera = orthoViewCamera(createCameraRecord('core-0'), { x: 0, y: 0.5, w: 0.5, h: 0.5 });
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-1, 0, 0, -1]);
  });

  it('R1 a window keeps the scale of the square', () => {
    const camera = orthoViewCamera(createCameraRecord('core-0'), { x: 0.25, y: 0.25, w: 0.5, h: 0.25 });
    expect(camera.right - camera.left).toBeCloseTo(1, 12);
    expect(camera.top - camera.bottom).toBeCloseTo(0.5, 12);
  });

  it('R1 a window leaves the position and the depth range alone', () => {
    const record = createCameraRecord('core-0');
    const full = orthoViewCamera(record);
    const part = orthoViewCamera(record, { x: 0.1, y: 0.2, w: 0.3, h: 0.4 });
    expect(part.position.toArray()).toEqual(full.position.toArray());
    expect([part.near, part.far]).toEqual([full.near, full.far]);
  });
});

describe('custom-cameras R9 the up axis of a stored record', () => {
  // A camera on the +Z axis, rolled so that image up is world +X.
  const rolled: RigCameraRecord = { ...createCameraRecord('core-0'), up: [1, 0, 0] };

  it('custom-cameras R9 the view camera takes the up the record carries', () => {
    expect(lookOf(createViewCamera(rolled), [0, 1, 0]).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-9);
    expect(lookOf(createViewCamera(createCameraRecord('core-0')), [0, 1, 0]).distanceTo(new Vector3(0, 1, 0))).toBeLessThan(1e-9);
  });

  it('custom-cameras R9 a relief view takes it too', () => {
    const relief = createViewCamera({ ...rolled, relief: { planeDistance: 1, shrinkPerUnit: 0.1 } });
    expect(lookOf(relief, [0, 1, 0]).distanceTo(new Vector3(1, 0, 0))).toBeLessThan(1e-9);
  });
});

describe('view-projection R1 createCandidateViewCamera', () => {
  it('R1 the frustum is square with side 2 * half and takes the candidate depth range', () => {
    const camera = orthoCandidateCamera(frontCandidate({ half: 2.5, near: 0.2, far: 40 }));
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-2.5, 2.5, 2.5, -2.5]);
    expect([camera.near, camera.far]).toEqual([0.2, 40]);
  });

  it('R1 the camera sits at the candidate position', () => {
    expect(createCandidateViewCamera(frontCandidate({ position: new Vector3(1, 2, 3) })).position.toArray()).toEqual([1, 2, 3]);
  });

  it('R1 the camera looks along minus the direction, with the candidate right and up as screen axes', () => {
    const camera = createCandidateViewCamera(
      frontCandidate({ position: new Vector3(3, 0, 0), direction: new Vector3(1, 0, 0), right: new Vector3(0, 0, -1), azimuthDeg: 90 }),
    );
    expect(lookOf(camera, [0, 0, -1]).distanceTo(new Vector3(-1, 0, 0))).toBeCloseTo(0, 6);
    expect(lookOf(camera, [1, 0, 0]).distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 6);
    expect(lookOf(camera, [0, 1, 0]).distanceTo(new Vector3(0, 1, 0))).toBeCloseTo(0, 6);
  });

  it('R1 the top camera is a rotation, not a mirror', () => {
    const camera = createCandidateViewCamera(
      frontCandidate({ position: new Vector3(0, 3, 0), direction: new Vector3(0, 1, 0), up: new Vector3(0, 0, -1), elevationDeg: 90 }),
    );
    expect(lookOf(camera, [0, 1, 0]).distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 6);
    expect(camera.quaternion.length()).toBeCloseTo(1, 6);
  });

  it('R1 the world matrix is already updated', () => {
    const camera = createCandidateViewCamera(frontCandidate());
    const corner = new Vector3(1.5, 1.5, 0).project(camera);
    expect([corner.x, corner.y]).toEqual([expect.closeTo(1, 6), expect.closeTo(1, 6)]);
  });
});

describe('view-projection R2 computeViewUpHint', () => {
  it('R2 is world Y up to 80 degrees either way', () => {
    for (const elevation of [0, 45, 80, -80]) expect(computeViewUpHint(elevation).toArray()).toEqual([0, 1, 0]);
  });

  it('R2 is minus Z looking down past 80 degrees and plus Z looking up', () => {
    expect(computeViewUpHint(90).toArray()).toEqual([0, 0, -1]);
    expect(computeViewUpHint(-81).toArray()).toEqual([0, 0, 1]);
  });

  it('R2 candidate construction and the record camera agree on up for every candidate', () => {
    for (const candidate of buildCandidates({ center: new Vector3(1, 2, 3), radius: 2 }, true)) {
      const camera = createViewCamera(recordOf(candidate));
      const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      expect(up.distanceTo(candidate.up), candidate.name).toBeCloseTo(0, 9);
    }
  });
});

describe('bas-relief views', () => {
  // The front record (3 out on +Z, half 1, depth 1 to 5) with rays converging: lateral scale 1 at depth 1, 0.6 at depth 5.
  const relief = { planeDistance: 1, shrinkPerUnit: 0.1 };
  const record: RigCameraRecord = { ...createCameraRecord('core-0'), relief };
  const scaleAt = (z: number): number => 1 - 0.1 * (3 - z - 1);
  const points = [new Vector3(0.5, -0.25, 2), new Vector3(0.5, -0.25, 0), new Vector3(-0.3, 0.4, -2)];

  it('R6 the basis carries the two numbers, zero for an orthographic record', () => {
    expect(readViewBasis(record)).toMatchObject(relief);
    expect(readViewBasis(createCameraRecord('core-0')).shrinkPerUnit).toBe(0);
  });

  it('R6 the lateral scale falls with depth and scales the image position', () => {
    const basis = readViewBasis(record);
    for (const point of points) {
      expect(computeLateralScale(basis, point)).toBeCloseTo(scaleAt(point.z), 12);
      const found = projectToViewImage(basis, point);
      expect(found.x).toBeCloseTo(point.x / scaleAt(point.z), 12);
      expect(found.y).toBeCloseTo(point.y / scaleAt(point.z), 12);
    }
  });

  it('R6 the lateral scale at a depth is 1 at the plane, linear in depth, and 1 everywhere without shrink', () => {
    expect(computeLateralScaleAtDepth(relief, 1)).toBeCloseTo(1, 12);
    expect(computeLateralScaleAtDepth(relief, 5)).toBeCloseTo(0.6, 12);
    expect(computeLateralScaleAtDepth(relief, 0)).toBeCloseTo(1.1, 12);
    expect(computeLateralScaleAtDepth({ planeDistance: 0, shrinkPerUnit: 0 }, 5)).toBe(1);
  });

  it('R6 the ray at a point comes from the single point behind the model', () => {
    const basis = readViewBasis(record);
    const centre = basis.position.clone().addScaledVector(basis.forward, relief.planeDistance + 1 / relief.shrinkPerUnit);
    for (const point of points) {
      const ray = computeViewRay(basis, point);
      expect(ray.length()).toBeCloseTo(1, 12);
      expect(ray.distanceTo(centre.clone().sub(point).normalize())).toBeCloseTo(0, 12);
    }
  });

  it('R6 the ray of an orthographic view is its forward axis', () => {
    const basis = readViewBasis(createCameraRecord('core-0'));
    expect(computeViewRay(basis, points[0]!).toArray()).toEqual(basis.forward.toArray());
  });

  it('R5 without relief the builders still return orthographic cameras', () => {
    expect(createViewCamera(createCameraRecord('core-0'))).toBeInstanceOf(OrthographicCamera);
    expect(createCandidateViewCamera(frontCandidate())).toBeInstanceOf(OrthographicCamera);
  });

  it('R5 the relief camera projects as the formulas say, near and far on -1 and 1', () => {
    const camera = createViewCamera(record);
    expect(camera).not.toBeInstanceOf(OrthographicCamera);
    const basis = readViewBasis(record);
    for (const point of points) {
      const projected = point.clone().project(camera);
      const expected = projectToViewImage(basis, point);
      expect(projected.x).toBeCloseTo(expected.x, 9);
      expect(projected.y).toBeCloseTo(expected.y, 9);
    }
    expect(new Vector3(0.2, 0.1, 2).project(camera).z).toBeCloseTo(-1, 9);
    expect(new Vector3(0.2, 0.1, -2).project(camera).z).toBeCloseTo(1, 9);
    const middle = new Vector3(0, 0, 0).project(camera).z;
    expect(middle).toBeGreaterThan(-1);
    expect(middle).toBeLessThan(1);
    const roundTrip = points[0]!.clone().project(camera).unproject(camera);
    expect(roundTrip.distanceTo(points[0]!)).toBeCloseTo(0, 9);
  });

  it('R5 a window shows that part of the same image', () => {
    const window = { x: 0.5, y: 0.125, w: 0.25, h: 0.5 };
    const full = createViewCamera(record);
    const part = createViewCamera(record, window);
    for (const point of points) {
      const whole = point.clone().project(full);
      const cut = point.clone().project(part);
      expect(cut.x).toBeCloseTo((whole.x - (2 * (window.x + window.w / 2) - 1)) / window.w, 9);
      expect(cut.y).toBeCloseTo((whole.y - (1 - 2 * (window.y + window.h / 2))) / window.h, 9);
      expect(cut.z).toBeCloseTo(whole.z, 9);
    }
  });

  it('R5 the candidate camera of a relief candidate projects like the camera of its record', () => {
    const candidate = frontCandidate({ half: 1, near: 1, far: 5, relief });
    const camera = createCandidateViewCamera(candidate);
    const basis = readViewBasis(record);
    for (const point of points) {
      const projected = point.clone().project(camera);
      const expected = projectToViewImage(basis, point);
      expect(projected.x).toBeCloseTo(expected.x, 9);
      expect(projected.y).toBeCloseTo(expected.y, 9);
    }
    expect(new Vector3(0.2, 0.1, 2).project(camera).z).toBeCloseTo(-1, 9);
    expect(new Vector3(0.2, 0.1, -2).project(camera).z).toBeCloseTo(1, 9);
  });
});

describe('view-projection R3 view basis and image position', () => {
  const candidates = buildCandidates({ center: new Vector3(0.4, -0.2, 0.1), radius: 1.7 }, true);
  const points = [new Vector3(0, 0, 0), new Vector3(1.1, -0.7, 0.3), new Vector3(-2, 3, -1)];

  it('R3 the basis is the record camera: unit axes, position, half and depth range', () => {
    const basis = readViewBasis(createCameraRecord('core-0'));
    expect(basis.position.toArray()).toEqual([0, 0, 3]);
    expect(basis.right.distanceTo(new Vector3(1, 0, 0))).toBeCloseTo(0, 12);
    expect(basis.up.distanceTo(new Vector3(0, 1, 0))).toBeCloseTo(0, 12);
    expect(basis.forward.distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 12);
    expect([basis.half, basis.near, basis.far]).toEqual([1, 1, 5]);
  });

  it('R3 the image position equals the record camera projection, steep views included', () => {
    expect(candidates.some((candidate) => Math.abs(candidate.elevationDeg) > 80)).toBe(true);
    for (const candidate of candidates) {
      const record = recordOf(candidate);
      const basis = readViewBasis(record);
      const camera = createViewCamera(record);
      for (const point of points) {
        const expected = point.clone().project(camera);
        const found = projectToViewImage(basis, point);
        expect(found.x, candidate.name).toBeCloseTo(expected.x, 9);
        expect(found.y, candidate.name).toBeCloseTo(expected.y, 9);
      }
    }
  });
});

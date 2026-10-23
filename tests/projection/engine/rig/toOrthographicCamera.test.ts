import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import type { CandidateCamera } from '../../../../src/projection/engine/rig/rigTypes';
import { toOrthographicCamera } from '../../../../src/projection/engine/rig/toOrthographicCamera';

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

describe('toOrthographicCamera', () => {
  it('engine R4 the frustum is square with side 2 * half and takes the candidate depth range', () => {
    const camera = toOrthographicCamera(frontCandidate({ half: 2.5, near: 0.2, far: 40 }));
    expect([camera.left, camera.right, camera.top, camera.bottom]).toEqual([-2.5, 2.5, 2.5, -2.5]);
    expect([camera.near, camera.far]).toEqual([0.2, 40]);
  });

  it('engine R4 the camera sits at the candidate position', () => {
    const camera = toOrthographicCamera(frontCandidate({ position: new Vector3(1, 2, 3) }));
    expect(camera.position.toArray()).toEqual([1, 2, 3]);
  });

  it('engine R4 the camera looks along minus the direction, with the candidate right and up as its screen axes', () => {
    const camera = toOrthographicCamera(frontCandidate());
    const look = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    const screenRight = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    const screenUp = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    expect(look.distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 6);
    expect(screenRight.distanceTo(new Vector3(1, 0, 0))).toBeCloseTo(0, 6);
    expect(screenUp.distanceTo(new Vector3(0, 1, 0))).toBeCloseTo(0, 6);
  });

  it('engine R4 a side camera (Right, azimuth 90) looks toward the model centre along minus its direction', () => {
    const camera = toOrthographicCamera(
      frontCandidate({ position: new Vector3(3, 0, 0), direction: new Vector3(1, 0, 0), right: new Vector3(0, 0, -1), up: new Vector3(0, 1, 0), azimuthDeg: 90 }),
    );
    const look = new Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
    expect(look.distanceTo(new Vector3(-1, 0, 0))).toBeCloseTo(0, 6);
    const screenRight = new Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
    expect(screenRight.distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 6);
  });

  it('engine R4 the top camera (looking straight down, screen-up toward minus Z) is oriented as a rotation, not mirrored', () => {
    const camera = toOrthographicCamera(
      frontCandidate({ position: new Vector3(0, 3, 0), direction: new Vector3(0, 1, 0), right: new Vector3(1, 0, 0), up: new Vector3(0, 0, -1), elevationDeg: 90 }),
    );
    const screenUp = new Vector3(0, 1, 0).applyQuaternion(camera.quaternion);
    expect(screenUp.distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 6);
    expect(camera.quaternion.length()).toBeCloseTo(1, 6);
  });

  it('engine R4 the world matrix is already updated, so projecting the model centre lands on screen centre', () => {
    const camera = toOrthographicCamera(frontCandidate());
    const projected = new Vector3(0, 0, 0).project(camera);
    expect(projected.x).toBeCloseTo(0, 6);
    expect(projected.y).toBeCloseTo(0, 6);
    const corner = new Vector3(1.5, 1.5, 0).project(camera);
    expect([corner.x, corner.y]).toEqual([expect.closeTo(1, 6), expect.closeTo(1, 6)]);
  });
});

import { MathUtils, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { computeGuideSide, readPlacedCamera } from '../../../src/app/customCameras/readPlacedCamera';
import { buildUserViews } from '../../../src/projection/engine/rig/buildUserViews';
import { createCameraRig } from '../../../src/viewport/cameraRig';

const BOUNDS = { center: new Vector3(1, 2, 3), radius: 2 };
const DISTANCE = 10;

// The orbit viewport looking from (azimuth, elevation) at the model centre moved by `pan`.
function orbit(azimuthDeg: number, elevationDeg: number, pan = new Vector3(), aspect = 1.6) {
  const rig = createCameraRig(aspect);
  rig.target.copy(BOUNDS.center).add(pan);
  const azimuth = MathUtils.degToRad(azimuthDeg);
  const elevation = MathUtils.degToRad(elevationDeg);
  rig.placeCamera(new Vector3(Math.cos(elevation) * Math.sin(azimuth), Math.sin(elevation), Math.cos(elevation) * Math.cos(azimuth)), DISTANCE);
  return rig;
}

const read = (rig: ReturnType<typeof orbit>, widthPx = 800, heightPx = 500) => readPlacedCamera({ camera: rig.orthographic, target: rig.target, widthPx, heightPx }, BOUNDS);

describe('computeGuideSide', () => {
  it('custom-cameras R17 the guide side is 0.7 of the smaller side of the viewport', () => {
    expect(computeGuideSide(800, 500)).toBeCloseTo(350);
    expect(computeGuideSide(300, 900)).toBeCloseTo(210);
  });
});

describe('readPlacedCamera', () => {
  it.each([
    [0, 0],
    [90, 0],
    [-135, 20],
    [45, -60],
    [30, 89.99],
    [200, -89.99],
  ])('custom-cameras R18 azimuth %s and elevation %s are the direction from the orbit target to the camera', (azimuthDeg, elevationDeg) => {
    const record = read(orbit(azimuthDeg, elevationDeg));
    expect(((record.azimuthDeg - azimuthDeg) % 360 + 540) % 360 - 180).toBeCloseTo(0, 6);
    expect(record.elevationDeg).toBeCloseTo(elevationDeg, 6);
  });

  it('custom-cameras R18 half the guide side, in world units of the orthographic view, over the radius', () => {
    const rig = orbit(0, 0);
    const halfHeight = DISTANCE * Math.tan(MathUtils.degToRad(20));
    expect(read(rig).halfInRadii).toBeCloseTo((halfHeight * (350 / 500)) / BOUNDS.radius);
    expect(read(orbit(0, 0, new Vector3(), 0.5), 250, 500).halfInRadii).toBeCloseTo((halfHeight * (175 / 500)) / BOUNDS.radius);
  });

  it('custom-cameras R18 the offsets are the target from the centre along the camera right and up axes, over the radius', () => {
    const record = read(orbit(90, 0, new Vector3(0, 0.5, -1.5))); // seen from the right, the screen right axis is -Z
    expect(record.rightInRadii).toBeCloseTo(0.75);
    expect(record.upInRadii).toBeCloseTo(0.25);
  });

  it('custom-cameras R18 the captured square is the guide square of a panned, tilted view', () => {
    const rig = orbit(-70, 35, new Vector3(0.6, -0.4, 0.9));
    const [view] = buildUserViews(BOUNDS, [read(rig)]);
    const right = new Vector3().setFromMatrixColumn(rig.orthographic.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(rig.orthographic.matrixWorld, 1);
    expect(view!.right.distanceTo(right)).toBeLessThan(1e-6);
    expect(view!.up.distanceTo(up)).toBeLessThan(1e-6);
    // The guide centre is the target: both squares are centred on the same line of sight.
    const across = view!.target.clone().sub(rig.target);
    expect(across.dot(right)).toBeCloseTo(0, 6);
    expect(across.dot(up)).toBeCloseTo(0, 6);
    expect(view!.half).toBeCloseTo(((rig.orthographic.top - rig.orthographic.bottom) / 2) * (350 / 500), 6);
  });
});

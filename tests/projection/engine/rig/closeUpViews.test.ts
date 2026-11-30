import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { buildCloseUpCamera, listViewDirections, projectSeenFaces } from '../../../../src/projection/engine/rig/closeUpViews';

const bounds = { center: new Vector3(1, 2, 3), radius: 4 };

describe('listViewDirections', () => {
  it('R56 returns the asked number of unit vectors', () => {
    const directions = listViewDirections(128);
    expect(directions).toHaveLength(128);
    for (const direction of directions) expect(direction.length()).toBeCloseTo(1, 6);
  });

  it('R56 spreads them over both hemispheres, no two alike', () => {
    const directions = listViewDirections(64);
    expect(directions.some((d) => d.y > 0.9)).toBe(true);
    expect(directions.some((d) => d.y < -0.9)).toBe(true);
    let nearest = Infinity;
    directions.forEach((a, i) => directions.forEach((b, j) => { if (i < j) nearest = Math.min(nearest, a.distanceTo(b)); }));
    expect(nearest).toBeGreaterThan(0.1);
  });
});

describe('buildCloseUpCamera', () => {
  const direction = new Vector3(1, 1, 1).normalize();

  it('R56 the window half is the ratio times the whole-model half', () => {
    const camera = buildCloseUpCamera(bounds, direction, 0, 0, 0.4, 'Close-up 1');
    expect(camera.half).toBeCloseTo(0.4 * bounds.radius * 1.02, 6);
  });

  it('R56 the target moves in the image plane only, by the asked amounts', () => {
    const centred = buildCloseUpCamera(bounds, direction, 0, 0, 0.4, 'a');
    const moved = buildCloseUpCamera(bounds, direction, 0.7, -0.3, 0.4, 'b');
    const shift = moved.target.clone().sub(centred.target);
    expect(shift.dot(centred.direction)).toBeCloseTo(0, 6);
    expect(shift.dot(centred.right)).toBeCloseTo(0.7, 6);
    expect(shift.dot(centred.up)).toBeCloseTo(-0.3, 6);
    expect(moved.position.clone().sub(centred.position).distanceTo(shift)).toBeCloseTo(0, 6);
  });

  it('R56 the view direction, depth range and role are those of an aux candidate', () => {
    const camera = buildCloseUpCamera(bounds, direction, 0.7, -0.3, 0.4, 'c');
    expect(camera.direction.distanceTo(direction)).toBeCloseTo(0, 6);
    expect(camera.role).toBe('aux');
    expect(camera.far - camera.near).toBeCloseTo(bounds.radius * 2.2, 6);
  });
});

describe('projectSeenFaces', () => {
  it('R56 keeps the seen faces that are not covered, with their place on the image plane', () => {
    const camera = buildCloseUpCamera(bounds, new Vector3(0, 0, 1), 0, 0, 0.4, 'front'); // looks down -z from +z: right = +x, up = +y
    const centres = Float32Array.from([2, 2, 3, 1, 5, 3, 1, 2, 3]); // face 0: +1 right of the centre, face 1: +3 up, face 2: at the centre
    const seen = Uint8Array.from([1, 1, 1]);
    const covered = Uint8Array.from([0, 0, 1]);
    const result = projectSeenFaces(seen, covered, centres, camera, bounds.center, new Float32Array(9));
    expect(Array.from(result.faces)).toEqual([0, 1]);
    expect(result.u[0]).toBeCloseTo(1, 5);
    expect(result.v[1]).toBeCloseTo(3, 5);
  });

  it('bas-relief R8 a relief view gives the inverse lateral scale at each seen face', () => {
    const whole = buildCloseUpCamera(bounds, new Vector3(0, 0, 1), 0, 0, 1, 'front'); // 12 in front of the centre
    const camera = { ...whole, relief: { planeDistance: 8, shrinkPerUnit: 0.1 } };
    const centres = Float32Array.from([1, 2, 3, 1, 2, 5]); // depth 12 and 10 from the camera
    const normals = Float32Array.from([0, 0, 1, 0, 0, 1]);
    const result = projectSeenFaces(Uint8Array.from([1, 1]), new Uint8Array(2), centres, camera, bounds.center, normals);
    expect(result.rays!.inverseScale[0]).toBeCloseTo(1 / 0.6, 5);
    expect(result.rays!.inverseScale[1]).toBeCloseTo(1 / 0.8, 5);
    expect(result.rays!.shrinkPerUnit).toBe(0.1);
    expect(result.rays!.forward.distanceTo(new Vector3(0, 0, -1))).toBeCloseTo(0, 6);
    expect(result.rays!.faceNormals).toBe(normals);
  });

  it('R56 leaves out faces the direction does not see', () => {
    const camera = buildCloseUpCamera(bounds, new Vector3(0, 0, 1), 0, 0, 0.4, 'front');
    const result = projectSeenFaces(Uint8Array.from([0, 1]), new Uint8Array(2), new Float32Array(6), camera, bounds.center, new Float32Array(6));
    expect(Array.from(result.faces)).toEqual([1]);
  });
});

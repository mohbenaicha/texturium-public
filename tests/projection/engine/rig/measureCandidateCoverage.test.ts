import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { measureCandidateCoverage } from '../../../../src/projection/engine/rig/measureCandidateCoverage';
import type { CandidateCamera } from '../../../../src/projection/engine/rig/rigTypes';
import { createFakeRenderer } from '../../../support/fakeRenderer';

// A small triangle with the given centroid and unit normal (the normal must not be the y axis).
function triangleAt(centre: Vector3, normal: Vector3): number[] {
  const u = new Vector3(0, 1, 0);
  const v = normal.clone().cross(u);
  const a = centre.clone().addScaledVector(u.clone().add(v), -0.1);
  const b = a.clone().addScaledVector(u, 0.3);
  const c = a.clone().addScaledVector(v, 0.3);
  return [a, b, c].flatMap((p) => p.toArray());
}

// Both faces sit at x = 3, far off the axis of a view looking down -z from (0, 0, 3).
function offAxisFaces(): BufferGeometry {
  const centre = new Vector3(3, 0, 0);
  const turnedOut = new Vector3(0.98, 0, 0.2).normalize(); // 78° from the axis
  const turnedIn = new Vector3(-0.9, 0, 0.436).normalize(); // 64° from the axis
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array([...triangleAt(centre, turnedOut), ...triangleAt(centre, turnedIn)]), 3));
  return geometry;
}

const view: CandidateCamera = {
  name: 'Front', role: 'core', azimuthDeg: 0, elevationDeg: 0,
  position: new Vector3(0, 0, 3), target: new Vector3(), direction: new Vector3(0, 0, 1), right: new Vector3(1, 0, 0), up: new Vector3(0, 1, 0),
  half: 4, near: 1, far: 5,
};

// The id render shows faces 0 and 1 (ids 1 and 2).
const seeingBoth = () =>
  createFakeRenderer({
    fillPixels: (buffer) => {
      new Uint8Array(buffer.buffer).set([1, 0, 0, 255, 2, 0, 0, 255]);
    },
  }).renderer;

const coverageOf = (candidate: CandidateCamera): number[] => {
  const result = measureCandidateCoverage(seeingBoth(), offAxisFaces(), [candidate], 16);
  if (!result.ok) throw new Error(result.error.message);
  expect(Array.from(result.value.visibleAnyAngle[0]!)).toEqual([1, 1]);
  return Array.from(result.value.coverage[0]!);
};

describe('measureCandidateCoverage', () => {
  it('R6 an orthographic view tests every face against its one direction', () => {
    expect(coverageOf(view)).toEqual([0, 1]);
  });

  it('bas-relief R7 a relief view tests each face against the ray at that face', () => {
    // The rays meet at z = -4, so the ray at x = 3 comes in 37° inward: it sees the face turned out and not the one turned in.
    expect(coverageOf({ ...view, relief: { planeDistance: 2, shrinkPerUnit: 0.2 } })).toEqual([1, 0]);
  });
});

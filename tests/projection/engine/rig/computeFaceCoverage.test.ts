import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  computeFaceAreasAndNormals,
  keepFacesFacingRays,
  keepFacesWithinCutoff,
} from '../../../../src/projection/engine/rig/computeFaceCoverage';

function indexedQuadPair(): BufferGeometry {
  // Two triangles: one in the XY plane facing +Z (area 0.5), one in the XZ plane facing +Y (area 2).
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    'position',
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 4, 1, 0, 0]), 3),
  );
  geometry.setIndex([0, 1, 2, 3, 4, 5]);
  return geometry;
}

describe('computeFaceAreasAndNormals', () => {
  it('R6 returns the area, unit normal and total area of every triangle of an indexed mesh', () => {
    const faces = computeFaceAreasAndNormals(indexedQuadPair());
    expect(faces.count).toBe(2);
    expect(faces.areas[0]).toBeCloseTo(0.5, 6);
    expect(faces.areas[1]).toBeCloseTo(2, 6);
    expect(faces.totalArea).toBeCloseTo(2.5, 6);
    expect(Array.from(faces.normals.slice(0, 3))).toEqual([0, 0, 1]);
    expect(Array.from(faces.normals.slice(3, 6))).toEqual([0, 1, 0]);
  });

  it('R6 gives a degenerate triangle zero area so it adds nothing to the surface total', () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 2, 2, 2, 2, 2, 2, 2, 2, 2]), 3));
    geometry.setIndex([0, 1, 2, 3, 4, 5]); // the second triangle has three equal corners
    const faces = computeFaceAreasAndNormals(geometry);
    expect(faces.areas[1]).toBe(0);
    expect(faces.totalArea).toBeCloseTo(0.5, 6);
  });
});

describe('keepFacesFacingRays', () => {
  // A relief view from (0, 0, 3) towards -z. Face 0 at x = 0 and face 1 at x = 1, both at depth 3.
  const view = { position: new Vector3(0, 0, 3), forward: new Vector3(0, 0, -1), planeDistance: 2, shrinkPerUnit: 0.3 };
  const centres = Float32Array.from([0, 0, 0, 1, 0, 0]);
  const lean = Math.sin((80 * Math.PI) / 180);
  const along = Math.cos((80 * Math.PI) / 180);
  const kept = (normal: [number, number, number], visible = [1, 1]) =>
    Array.from(keepFacesFacingRays(Uint8Array.from(visible), Float32Array.from([...normal, ...normal]), centres, view, 75));

  it('bas-relief R7 tests each face against the ray at its centre', () => {
    // The ray at x = 1 leans by atan(0.3 / 0.7) = 23 degrees, so a normal 80 degrees off the axis is 57 degrees off that ray.
    expect(kept([lean, 0, along])).toEqual([0, 1]);
    expect(kept([-lean, 0, along])).toEqual([0, 0]);
  });

  it('bas-relief R7 a face the render did not see stays uncovered', () => {
    expect(kept([0, 0, 1], [0, 1])).toEqual([0, 1]);
  });
});

describe('keepFacesWithinCutoff', () => {
  const normals = new Float32Array([0, 0, 1, 0, 1, 0, Math.sin(Math.PI / 12), 0, Math.cos(Math.PI / 12)]);

  it('R6 keeps visible faces that face the camera within 75 degrees and drops the others', () => {
    const visible = Uint8Array.from([1, 1, 1]);
    const kept = keepFacesWithinCutoff(visible, normals, new Vector3(0, 0, 1), 75);
    expect(Array.from(kept)).toEqual([1, 0, 1]); // face 1 is 90 degrees away; face 2 is 15 degrees away
  });

  it('R6 the cutoff is 75 degrees: 74.5 degrees is covered, 75.5 degrees is not', () => {
    const at = (degrees: number) =>
      new Float32Array([Math.sin((degrees * Math.PI) / 180), 0, Math.cos((degrees * Math.PI) / 180)]);
    const inside = keepFacesWithinCutoff(Uint8Array.from([1]), at(74.5), new Vector3(0, 0, 1), 75);
    const outside = keepFacesWithinCutoff(Uint8Array.from([1]), at(75.5), new Vector3(0, 0, 1), 75);
    expect([inside[0], outside[0]]).toEqual([1, 0]);
  });

  it('R6 faces that were not visible stay uncovered even when they face the camera', () => {
    const kept = keepFacesWithinCutoff(Uint8Array.from([0, 0, 0]), normals, new Vector3(0, 0, 1), 75);
    expect(Array.from(kept)).toEqual([0, 0, 0]);
  });

  it('R6 does not change the visibility flags it was given', () => {
    const visible = Uint8Array.from([1, 1, 1]);
    keepFacesWithinCutoff(visible, normals, new Vector3(0, 0, 1), 75);
    expect(Array.from(visible)).toEqual([1, 1, 1]);
  });
});

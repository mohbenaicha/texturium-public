import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { computeFaceCentres } from '../../../../src/projection/engine/rig/computeFaceCoverage';
import { chooseCloseUps } from '../../../../src/projection/engine/rig/chooseCloseUps';
import { CLOSE_UP_DIRECTIONS, CLOSE_UP_HALF_RATIO, type CandidateCamera } from '../../../../src/projection/engine/rig/rigTypes';

const bounds = { center: new Vector3(0, 0, 0), radius: 10 };
// Faces 0-3 lie 20 apart along x, all facing +z (every direction with z > cos 75 sees them; the fake render says all are visible).
const faceCount = 4;
const centres = Float32Array.from(Array.from({ length: faceCount }, (_, f) => [f * 20, 0, 0]).flat());
const faces = { count: faceCount, areas: new Float32Array(faceCount).fill(1), normals: Float32Array.from(Array.from({ length: faceCount }, () => [0, 0, 1]).flat()), totalArea: faceCount };
const allVisible = (cameras: CandidateCamera[]) => ({ ok: true as const, value: cameras.map(() => new Uint8Array(faceCount).fill(1)) });
const neverRendered = () => { throw new Error('rendered'); };
const cover = (...covered: number[]): Uint8Array[] => [Uint8Array.from({ length: faceCount }, (_, f) => (covered.includes(f) ? 1 : 0))];
const run = (maxCount: number, covered: Uint8Array[], renderVisible: Parameters<typeof chooseCloseUps>[0]['renderVisible'] = allVisible) =>
  chooseCloseUps({ bounds, faces, faceCentres: centres, baselineCoverage: covered, maxCount, renderVisible });

describe('chooseCloseUps', () => {
  it('R56 asking for none renders nothing', () => {
    const result = run(0, cover(0), neverRendered);
    expect(result.ok && result.value.cameras).toEqual([]);
  });

  it('R56 renders one view per direction, whole-model sized', () => {
    let rendered: CandidateCamera[] = [];
    run(1, cover(0), (cameras) => { rendered = cameras; return allVisible(cameras); });
    expect(rendered).toHaveLength(CLOSE_UP_DIRECTIONS);
    expect(rendered[0]!.half).toBeCloseTo(bounds.radius * 1.02, 6);
  });

  it('R56 each pick is a window of the close-up size that covers the faces left over, so coverage rises', () => {
    const result = run(4, cover(0));
    if (!result.ok) throw new Error('failed');
    expect(result.value.cameras.length).toBe(3); // faces 1, 2, 3 are 20 apart, each needs its own window; face 0 was covered
    for (const camera of result.value.cameras) expect(camera.half).toBeCloseTo(bounds.radius * 1.02 * CLOSE_UP_HALF_RATIO, 6);
    expect(result.value.coveragePct).toBe(100);
  });

  it('R56 stops at the asked count', () => {
    const result = run(2, cover(0));
    expect(result.ok && result.value.cameras.length).toBe(2);
    expect(result.ok && result.value.coveragePct).toBe(75);
  });

  it('R56 picks nothing when the cores already cover everything', () => {
    const result = run(5, cover(0, 1, 2, 3));
    expect(result.ok && result.value.cameras).toEqual([]);
    expect(result.ok && result.value.coveragePct).toBe(100);
  });

  it('R56 a face a direction sees only at a grazing angle is not counted', () => {
    const grazing = { ...faces, normals: Float32Array.from(Array.from({ length: faceCount }, () => [1, 0, 0]).flat()) }; // facing +x: directions near +x see them
    const result = chooseCloseUps({ bounds, faces: grazing, faceCentres: centres, baselineCoverage: cover(0), maxCount: 4, renderVisible: allVisible });
    const cameras = result.ok ? result.value.cameras : [];
    expect(cameras.length).toBeGreaterThan(0);
    expect(cameras.every((camera) => camera.direction.x > Math.cos((75 * Math.PI) / 180))).toBe(true);
  });

  it('R56 the same input gives the same cameras', () => {
    const targets = (maxCount: number): number[][] => { const result = run(maxCount, cover(0)); return result.ok ? result.value.cameras.map((camera) => camera.target.toArray()) : []; };
    expect(targets(3)).toEqual(targets(3));
    expect(targets(3)).toHaveLength(3);
  });

  it('bas-relief R8 a close-up takes its whole view relief, near and far, and keeps the orthographic window size', () => {
    // A fit that starts each whole view three times as wide and moves its planes, as a relief fit does.
    const relief = { planeDistance: 7, shrinkPerUnit: 0.001 };
    const fitView = (candidate: CandidateCamera): CandidateCamera => ({ ...candidate, relief, near: 7, far: 61, half: candidate.half * 3 });
    const result = chooseCloseUps({ bounds, faces, faceCentres: centres, baselineCoverage: cover(0), maxCount: 4, renderVisible: allVisible, fitView });
    if (!result.ok) throw new Error('failed');
    expect(result.value.cameras.length).toBe(3); // a window three times as wide would take faces 20 apart together
    for (const camera of result.value.cameras) {
      expect(camera.relief).toEqual(relief);
      expect(camera.near).toBe(7);
      expect(camera.far).toBe(61);
      expect(camera.half).toBeCloseTo(bounds.radius * 1.02 * CLOSE_UP_HALF_RATIO, 6);
    }
  });

  it('R56 passes a render error on', () => {
    const result = run(1, cover(0), () => ({ ok: false, error: { code: 'internal', message: 'no gpu' } }));
    expect(result.ok).toBe(false);
  });
});

describe('computeFaceCentres', () => {
  it('R56 gives the mean of each triangle\'s corners', async () => {
    const { BufferAttribute, BufferGeometry } = await import('three');
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(Float32Array.from([0, 0, 0, 3, 0, 0, 0, 3, 0]), 3));
    expect(Array.from(computeFaceCentres(geometry))).toEqual([1, 1, 0]);
  });
});

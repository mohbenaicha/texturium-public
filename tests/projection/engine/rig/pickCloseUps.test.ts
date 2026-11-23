import { describe, expect, it } from 'vitest';
import { pickCloseUps, type DirectionSeenFaces } from '../../../../src/projection/engine/rig/pickCloseUps';

// A direction that sees the given faces, each at (u, v).
function direction(seen: Array<[face: number, u: number, v: number]>): DirectionSeenFaces {
  return { faces: Int32Array.from(seen.map(([face]) => face)), u: Float32Array.from(seen.map(([, u]) => u)), v: Float32Array.from(seen.map(([, , v]) => v)) };
}
const areas = (count: number, value = 1): Float32Array => new Float32Array(count).fill(value);
const run = (directions: DirectionSeenFaces[], faceAreas: Float32Array, count: number, halfWindow = 1) => pickCloseUps({ directions, faceAreas, halfWindow, count, centresPerDirection: 120 });

describe('pickCloseUps', () => {
  it('R56 each pick takes the direction and window that adds the most uncovered area', () => {
    const picks = run([direction([[0, 0, 0], [1, 0.5, 0]]), direction([[2, 0, 0], [3, 0.5, 0], [4, 0, 0.5]])], areas(5), 1);
    expect(picks).toHaveLength(1);
    expect(picks[0]!.directionIndex).toBe(1);
    expect(picks[0]!.gainArea).toBe(3);
  });

  it('R56 a face outside the window is not covered by it', () => {
    const picks = run([direction([[0, 0, 0], [1, 5, 0]])], areas(2), 1, 1);
    expect(picks[0]!.gainArea).toBe(1); // face 1 is 5 away, the window reaches 1
  });

  it('R56 a face an earlier pick covered adds nothing to a later one', () => {
    const picks = run([direction([[0, 0, 0], [1, 0, 0]]), direction([[0, 0, 0], [1, 0, 0], [2, 9, 9]])], areas(3), 2);
    expect(picks.map((pick) => pick.directionIndex)).toEqual([0, 1]);
    expect(picks.map((pick) => pick.gainArea)).toEqual([2, 1]); // direction 1 first takes the same 2 faces plus none of face 2 at its window, so the tie goes to direction 0
  });

  it('R56 stops when no pair adds area, before reaching the asked count', () => {
    const picks = run([direction([[0, 0, 0]])], areas(1), 5);
    expect(picks).toHaveLength(1);
  });

  it('R56 asking for zero close-ups picks nothing', () => {
    expect(run([direction([[0, 0, 0]])], areas(1), 0)).toEqual([]);
  });

  it('R56 area, not face count, decides the gain', () => {
    const picks = run([direction([[0, 0, 0], [1, 0, 0]]), direction([[2, 0, 0]])], Float32Array.from([1, 1, 5]), 1);
    expect(picks[0]!.directionIndex).toBe(1);
  });

  it('R56 ties go to the lower direction, then the lower face', () => {
    const picks = run([direction([[0, 0, 0]]), direction([[1, 0, 0]])], areas(2), 1);
    expect(picks[0]!.directionIndex).toBe(0);
    const sameDirection = run([direction([[0, 0, 0], [1, 9, 9]])], areas(2), 1);
    expect(sameDirection[0]!.centreU).toBe(0);
  });

  it('R56 the same input gives the same picks', () => {
    const input = [direction([[0, 0, 0], [1, 0.5, 0], [2, 3, 3]]), direction([[2, 3, 3], [3, 3.5, 3]])];
    expect(run(input, areas(4), 2)).toEqual(run(input, areas(4), 2));
  });

  it('R56 with many faces only a spread of window centres is tried, still finding a full window', () => {
    const seen: Array<[number, number, number]> = Array.from({ length: 1000 }, (_, face) => [face, face * 0.001, 0]);
    const picks = pickCloseUps({ directions: [direction(seen)], faceAreas: areas(1000), halfWindow: 1, count: 1, centresPerDirection: 10 });
    expect(picks[0]!.gainArea).toBe(1000); // every face is within 1 of every spread centre
  });
});

import { describe, expect, it } from 'vitest';
import { findLitIslands, isEmptyIsland } from '../../../src/generation/normal/findLitIslands';
import { joinMeshes, quadMesh, solidPicture } from './meshFixtures';

const SIDE = 64;
const MESH = joinMeshes(quadMesh({ centre: [0.25, 0.25], half: 0.125 }), quadMesh({ centre: [0.75, 0.75], half: 0.125, at: 1 }));

describe('findLitIslands', () => {
  it('normal-map R15 returns every lit island with its number, triangles and grown area', () => {
    const lit = findLitIslands(solidPicture(SIDE, [120, 120, 120]), MESH);
    expect(lit.map((island) => island.index)).toEqual([0, 1]);
    expect(lit.map((island) => island.triangles.length)).toEqual([2, 2]);
    expect(lit[0]!.area.minX).toBeLessThanOrEqual(5); // the quad starts at 8, grown by 3 px
  });

  it('normal-map R15 an island the bake did not reach is dropped and the others keep their numbers', () => {
    const source = solidPicture(SIDE, [0, 0, 0]);
    for (let y = 36; y < 60; y += 1) for (let x = 36; x < 60; x += 1) source.rgba.set([120, 120, 120, 255], (y * SIDE + x) * 4);
    expect(findLitIslands(source, MESH).map((island) => island.index)).toEqual([1]);
    expect(findLitIslands(solidPicture(SIDE, [0, 0, 0]), MESH)).toEqual([]);
  });

  it('normal-map R15 an island is empty under 5 percent lit texels, or with no texel at all', () => {
    expect(isEmptyIsland(4, 100)).toBe(true);
    expect(isEmptyIsland(5, 100)).toBe(false);
    expect(isEmptyIsland(0, 0)).toBe(true);
  });
});

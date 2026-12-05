import { describe, expect, it } from 'vitest';
import { buildLayoutSheet } from '../../../src/generation/normal/buildLayoutSheet';
import { findLitIslands } from '../../../src/generation/normal/findLitIslands';
import { handleNormalWork } from '../../../src/generation/normal/handleNormalWork';
import type { UvMesh } from '../../../src/generation/normal/uprightTypes';
import { joinMeshes, quadMesh, solidPicture } from './meshFixtures';

const SIDE = 64;
const texel = (rgba: Uint8ClampedArray, x: number, y: number): number[] => [...rgba.slice((y * SIDE + x) * 4, (y * SIDE + x) * 4 + 4)];

function sheetOf(source: ReturnType<typeof solidPicture>, mesh: UvMesh) {
  const built = buildLayoutSheet(source, mesh);
  if (!built.ok) throw new Error(built.error.message);
  return built.value;
}

describe('buildLayoutSheet', () => {
  it('normal-map R21 island pixels stay at their own place, everything else is black', () => {
    const sheet = sheetOf(solidPicture(SIDE, [200, 100, 50]), quadMesh({ centre: [0.5, 0.5], half: 0.25 }));
    expect(sheet.picture.side).toBe(SIDE);
    expect(texel(sheet.picture.rgba, 32, 32)).toEqual([200, 100, 50, 255]);
    expect(texel(sheet.picture.rgba, 14, 32)).toEqual([200, 100, 50, 255]); // within the 3 px growth of the edge at 16
    expect(texel(sheet.picture.rgba, 13, 32)).toEqual([200, 100, 50, 255]); // centre 2.5 px out
    expect(texel(sheet.picture.rgba, 12, 32)).toEqual([0, 0, 0, 255]); // centre 3.5 px out
    expect(texel(sheet.picture.rgba, 10, 32)).toEqual([0, 0, 0, 255]);
    expect(texel(sheet.picture.rgba, 0, 0)).toEqual([0, 0, 0, 255]);
  });

  it('normal-map R21 a turned island is not turned back and a pixel keeps its position', () => {
    const source = solidPicture(SIDE, [90, 90, 90]);
    source.rgba.set([250, 10, 10, 255], (32 * SIDE + 40) * 4);
    const sheet = sheetOf(source, quadMesh({ centre: [0.5, 0.5], half: 0.25, turnDeg: 45 }));
    expect(texel(sheet.picture.rgba, 40, 32)).toEqual([250, 10, 10, 255]);
    expect(texel(sheet.picture.rgba, 18, 18)).toEqual([0, 0, 0, 255]); // outside the diamond, inside its bounding box
  });

  it('normal-map R21 an empty island is left out while a lit one stays', () => {
    const source = solidPicture(SIDE, [0, 0, 0]);
    for (let y = 36; y < 60; y += 1) for (let x = 36; x < 60; x += 1) source.rgba.set([120, 120, 120, 255], (y * SIDE + x) * 4);
    const mesh = joinMeshes(quadMesh({ centre: [0.25, 0.25], half: 0.125 }), quadMesh({ centre: [0.75, 0.75], half: 0.125, at: 1 }));
    expect(sheetOf(source, mesh).islandIds).toEqual([1]); // the second island is the lit one
    expect(findLitIslands(source, mesh).map((island) => island.index)).toEqual([1]);

    // through the finish step: the empty island stays flat, the lit one takes the returned height
    const height = solidPicture(SIDE, [200, 200, 200]);
    const made = handleNormalWork({ kind: 'finish', height, sheet: sheetOf(source, mesh), mesh });
    if (made.kind !== 'finish') throw new Error('wrong answer');
    expect(texel(made.baseHeight.rgba, 16, 16)).toEqual([0, 0, 0, 255]);
    expect(texel(made.normal.rgba, 16, 16)).toEqual([128, 128, 255, 255]);
    expect(texel(made.baseHeight.rgba, 48, 48)).toEqual([200, 200, 200, 255]);
  });

  it('normal-map R21 islands that overflow an upright sheet are not refused', () => {
    const quads = Array.from({ length: 20 }, (_, k) => quadMesh({ centre: [0.5, 0.5], half: 0.5, at: k }));
    expect(buildLayoutSheet(solidPicture(SIDE, [200, 100, 50]), joinMeshes(...quads)).ok).toBe(true);
  });

  it('normal-map R15 no baked area and a layout outside the picture are refused with the exact messages', () => {
    const mesh = quadMesh({ centre: [0.5, 0.5], half: 0.25 });
    expect(buildLayoutSheet(solidPicture(SIDE, [0, 0, 0]), mesh)).toMatchObject({ ok: false, error: { message: 'The albedo has no baked area to read relief from.' } });
    expect(buildLayoutSheet(solidPicture(SIDE, [9, 99, 9]), quadMesh({ centre: [0.5, 0.5], half: 25 }))).toMatchObject({ ok: false, error: { message: 'The UV layout reaches outside the picture.' } });
  });
});

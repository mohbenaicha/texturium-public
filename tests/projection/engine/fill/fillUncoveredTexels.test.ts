import { BufferAttribute, BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { fillUncoveredTexels } from '../../../../src/projection/engine/fill/fillUncoveredTexels';
import { ensureUvs, type UnwrapRunner } from '../../../../src/projection/engine/model/ensureUvs';
import { loadModel } from '../../../../src/projection/engine/model/loadModel';
import { unwrapMesh } from '../../../../src/projection/engine/model/unwrapMesh';
import { createNodeXAtlasApi } from '../../../support/createNodeXAtlasApi';
import { rasterizeUvFaces } from '../../../support/rasterizeUvFaces';
import { readFixtureModel } from '../../../support/readFixtureModel';

const N = 32;
const RED: [number, number, number] = [255, 0, 0];
const BLUE: [number, number, number] = [0, 0, 255];

// UV positions given as texel-centre coordinates so every vertex sits exactly in the middle of a texel.
function mesh(positions: number[], texelUvs: number[], indices: number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(texelUvs.map((value) => value / N)), 2));
  geometry.setIndex(indices);
  return geometry;
}

const texelAt = (x: number, y: number): number => (Math.floor(y) * N + Math.floor(x)) * 4;

describe('fillUncoveredTexels', () => {
  it('R18 fills an uncovered island from its 3D neighbour, not from the island next to it in the UV image', () => {
    // Face 0 (red, covered) and face 1 (uncovered) share a 3D edge but sit far apart in UV.
    // Face 2 (blue, covered) is far away in 3D but touches face 1 in the UV image.
    const geometry = mesh(
      [0, 0, 0, 1, 0, 0, 0, 1, 0, /* face 1 */ 1, 0, 0, 0, 1, 0, 1, 1, 0, /* face 2 */ 10, 10, 0, 11, 10, 0, 10, 11, 0],
      [4.5, 4.5, 12.5, 4.5, 4.5, 12.5, /* face 1 */ 20.5, 4.5, 20.5, 12.5, 28.5, 4.5, /* face 2 */ 20.5, 14.5, 28.5, 14.5, 20.5, 22.5],
      [0, 1, 2, 3, 4, 5, 6, 7, 8],
    );
    const { color, covered } = rasterizeUvFaces(geometry, N, (face) => (face === 0 ? RED : face === 2 ? BLUE : undefined));
    const stats = fillUncoveredTexels(geometry, N, color, covered);
    const inside = texelAt(22.5, 6.5); // a texel inside face 1
    expect(covered[inside / 4]).toBe(0);
    expect(color[inside]).toBeGreaterThan(200); // red from the 3D neighbour
    expect(color[inside + 2]).toBeLessThan(60); // not blue from the UV neighbour
    expect(stats.unfilledPct).toBe(0);
  });

  it('R18 propagates with inverse squared distance weights and writes back by barycentric interpolation', () => {
    // Vertex V is uncovered and joined to A (distance 1, red) and B (distance 2, blue): weights 1 and 1/4.
    const geometry = mesh([0, 0, 0, 1, 0, 0, 0, 2, 0], [4.5, 4.5, 20.5, 4.5, 4.5, 20.5], [0, 1, 2]);
    const { color, covered } = rasterizeUvFaces(geometry, N, () => undefined);
    for (const [x, y, rgb] of [[20.5, 4.5, RED], [4.5, 20.5, BLUE]] as const) {
      covered[Math.floor(y) * N + Math.floor(x)] = 1;
      color.set(rgb, texelAt(x, y));
    }
    fillUncoveredTexels(geometry, N, color, covered);
    const atV = texelAt(4.5, 4.5);
    expect(Math.abs(color[atV]! - 204)).toBeLessThanOrEqual(2); // (255 * 1 + 0 * 0.25) / 1.25
    expect(Math.abs(color[atV + 1]! - 0)).toBeLessThanOrEqual(2);
    expect(Math.abs(color[atV + 2]! - 51)).toBeLessThanOrEqual(2); // (0 * 1 + 255 * 0.25) / 1.25
  });

  it('R18 never changes a covered texel or a texel outside the mesh', () => {
    const geometry = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], [4.5, 4.5, 12.5, 4.5, 4.5, 12.5, 20.5, 4.5, 20.5, 12.5, 28.5, 4.5], [0, 1, 2, 3, 4, 5]);
    const { color, covered } = rasterizeUvFaces(geometry, N, (face) => (face === 0 ? RED : undefined));
    const before = Uint8ClampedArray.from(color);
    fillUncoveredTexels(geometry, N, color, covered);
    for (let t = 0; t < N * N; t += 1) {
      if (covered[t] || before[t * 4 + 3] === 0) expect(Array.from(color.subarray(t * 4, t * 4 + 4))).toEqual(Array.from(before.subarray(t * 4, t * 4 + 4)));
    }
  });

  it('R18 reports covered, filled and unfilled shares that add up to the mesh texels', () => {
    const geometry = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0], [4.5, 4.5, 12.5, 4.5, 4.5, 12.5, 20.5, 4.5, 20.5, 12.5, 28.5, 4.5], [0, 1, 2, 3, 4, 5]);
    const { color, covered, meshTexels } = rasterizeUvFaces(geometry, N, (face) => (face === 0 ? RED : undefined));
    const stats = fillUncoveredTexels(geometry, N, color, covered);
    expect(stats.meshTexels).toBe(meshTexels);
    expect(stats.coveredPct + stats.filledPct + stats.unfilledPct).toBeCloseTo(100, 1);
    expect(stats.filledPct).toBeGreaterThan(0);
  });

  it('R18 a mesh with no covered texel at all cannot be filled and reports every texel unfilled', () => {
    const geometry = mesh([0, 0, 0, 1, 0, 0, 0, 1, 0], [4.5, 4.5, 12.5, 4.5, 4.5, 12.5], [0, 1, 2]);
    const { color, covered } = rasterizeUvFaces(geometry, N, () => undefined);
    const stats = fillUncoveredTexels(geometry, N, color, covered);
    expect(stats.unfilledPct).toBeGreaterThan(99);
  });
});

// Runs the real xatlas code in this process instead of a Web Worker.
const runInProcess: UnwrapRunner = async (request) => unwrapMesh(await createNodeXAtlasApi(), request);

describe('fillUncoveredTexels on the validation models', () => {
  // Every 10th block of 50 consecutive faces is uncovered, the rest carries one colour; after the fill no mesh texel may be empty.
  async function fillModel(name: 'T-skarrik-21k' | 'kroot_elder_1model') {
    const loaded = await loadModel(readFixtureModel(name));
    if (!loaded.ok) throw new Error('load failed');
    let model = loaded.value;
    if (model.meshRecord.uvSource === 'none') {
      const unwrapped = await ensureUvs(model, { resolution: 1024, paddingTexels: 3 }, {}, runInProcess);
      if (!unwrapped.ok) throw new Error('unwrap failed');
      model = unwrapped.value;
    }
    const sizePx = 512;
    const { color, covered, meshTexels } = rasterizeUvFaces(model.geometry, sizePx, (face) => (Math.floor(face / 50) % 10 === 3 ? undefined : [200, 100, 50]));
    const stats = fillUncoveredTexels(model.geometry, sizePx, color, covered);
    return { stats, color, meshTexels, sizePx };
  }

  for (const name of ['T-skarrik-21k', 'kroot_elder_1model'] as const) {
    it(`R18 ${name}: no mesh texel is left empty and the filled texels take the colour of their surface neighbours`, async () => {
      const { stats, color, meshTexels, sizePx } = await fillModel(name);
      expect(stats.meshTexels).toBe(meshTexels);
      expect(stats.filledPct).toBeGreaterThan(3); // there really were holes
      expect(stats.unfilledPct).toBe(0);
      for (let t = 0; t < sizePx * sizePx; t += 1) {
        if (color[t * 4 + 3]! <= 127) continue;
        expect(Math.abs(color[t * 4]! - 200)).toBeLessThanOrEqual(2);
        expect(Math.abs(color[t * 4 + 1]! - 100)).toBeLessThanOrEqual(2);
        expect(Math.abs(color[t * 4 + 2]! - 50)).toBeLessThanOrEqual(2);
      }
    }, 120_000);
  }

  describe("pick mode (mask-mode R11): every texel keeps one existing colour, never a mix", () => {
    const isPicked = (color: Uint8ClampedArray, texel: number, colours: [number, number, number][]): boolean =>
      colours.some((rgb) => rgb[0] === color[texel] && rgb[1] === color[texel + 1] && rgb[2] === color[texel + 2]);

    it('mask-mode R11 a texel between a near red vertex and a far blue one takes the nearest vertex colour exactly, not the weighted blend', () => {
      const geometry = mesh([0, 0, 0, 1, 0, 0, 0, 2, 0], [4.5, 4.5, 20.5, 4.5, 4.5, 20.5], [0, 1, 2]);
      const { color, covered } = rasterizeUvFaces(geometry, N, () => undefined);
      for (const [x, y, rgb] of [[20.5, 4.5, RED], [4.5, 20.5, BLUE]] as const) {
        covered[Math.floor(y) * N + Math.floor(x)] = 1;
        color.set(rgb, texelAt(x, y));
      }
      fillUncoveredTexels(geometry, N, color, covered, 'pick');
      expect([...color.subarray(texelAt(4.5, 4.5), texelAt(4.5, 4.5) + 3)]).toEqual(RED); // the average mode gives (204, 0, 51)
      for (let t = 0; t < N * N; t += 1) if (color[t * 4 + 3]! > 127) expect(isPicked(color, t * 4, [RED, BLUE])).toBe(true);
    });

    it('mask-mode R11 a vertex takes the colour held by most covered texels under its faces', () => {
      // One welded vertex P is a corner of three faces whose UV copies of P sit on texels coloured red, red and blue.
      const geometry = mesh(
        [0, 0, 0, 1, 0, 0, 0, 1, 0, /* P again */ 0, 0, 0, 0, 1, 0, -1, 0, 0, /* P again */ 0, 0, 0, -1, 0, 0, 0, -1, 0],
        [4.5, 4.5, 12.5, 4.5, 4.5, 12.5, 20.5, 4.5, 20.5, 12.5, 28.5, 4.5, 4.5, 20.5, 12.5, 20.5, 4.5, 28.5],
        [0, 1, 2, 3, 4, 5, 6, 7, 8],
      );
      const { color, covered } = rasterizeUvFaces(geometry, N, () => undefined);
      for (const [x, y, rgb] of [[4.5, 4.5, RED], [20.5, 4.5, RED], [4.5, 20.5, BLUE]] as const) {
        covered[Math.floor(y) * N + Math.floor(x)] = 1;
        color.set(rgb, texelAt(x, y));
      }
      fillUncoveredTexels(geometry, N, color, covered, 'pick');
      const inside = texelAt(6.5, 6.5); // a texel inside the first face, next to vertex P
      expect([...color.subarray(inside, inside + 3)]).toEqual(RED);
    });

    it('mask-mode R11 average mode is the default and is unchanged', () => {
      const geometry = mesh([0, 0, 0, 1, 0, 0, 0, 2, 0], [4.5, 4.5, 20.5, 4.5, 4.5, 20.5], [0, 1, 2]);
      const { color, covered } = rasterizeUvFaces(geometry, N, () => undefined);
      for (const [x, y, rgb] of [[20.5, 4.5, RED], [4.5, 20.5, BLUE]] as const) {
        covered[Math.floor(y) * N + Math.floor(x)] = 1;
        color.set(rgb, texelAt(x, y));
      }
      fillUncoveredTexels(geometry, N, color, covered, 'average');
      expect(Math.abs(color[texelAt(4.5, 4.5)]! - 204)).toBeLessThanOrEqual(2);
    });
  });
});

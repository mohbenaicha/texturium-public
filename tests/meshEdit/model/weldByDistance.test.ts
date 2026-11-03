import { describe, expect, it } from 'vitest';
import { withTopology, type EditableMesh } from '../../../src/meshEdit/model/editableMesh';
import { describeMerge, weldByDistance, type MergeOutcome } from '../../../src/meshEdit/model/weldByDistance';

interface MeshSpec {
  positions: number[];
  index: number[];
  uvs?: number[];
  normals?: number[];
  hidden?: number[];
}

function build({ positions, index, uvs, normals, hidden }: MeshSpec): EditableMesh {
  const attributes: EditableMesh['attributes'] = new Map([['position', { array: Float32Array.from(positions), itemSize: 3 }]]);
  if (uvs) attributes.set('uv', { array: Float32Array.from(uvs), itemSize: 2 });
  if (normals) attributes.set('normal', { array: Float32Array.from(normals), itemSize: 3 });
  return withTopology({ meshOrdinal: 0, attributes, index: Uint32Array.from(index), hidden: Uint8Array.from(hidden ?? new Array<number>(index.length / 3).fill(0)), radius: 10 });
}

function merged(outcome: MergeOutcome): { mesh: EditableMesh; report: Extract<MergeOutcome, { ok: true }>['report'] } {
  if (!outcome.ok) throw new Error(`refused: ${outcome.reason}`);
  return outcome;
}

const FLAT = [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1];
// A quad as two triangles with its two shared corners stored twice (same UV, same normal): 6 vertices for 4 positions.
const SPLIT_QUAD: MeshSpec = {
  positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
  index: [0, 1, 2, 3, 4, 5],
  uvs: [0, 0, 1, 0, 0, 1, 1, 0, 1, 1, 0, 1],
  normals: FLAT,
};

describe('R19 R20 merge by distance', () => {
  it('R20 exact duplicates with the same UV and normal become one vertex (distance 0)', () => {
    const { mesh, report } = merged(weldByDistance(build(SPLIT_QUAD), 'all-visible', 0));
    expect(mesh.attributes.get('position')!.array.length / 3).toBe(4);
    expect(report.mergedVertices).toBe(2);
    expect(report.removedTriangles).toBe(0);
    expect(mesh.index.length / 3).toBe(2);
    expect(mesh.elementCount).toBe(1);
  });

  it('R20 close vertices snap to their centroid but stay apart when their UVs differ (a seam)', () => {
    const base = build({
      positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0.0004, 0, 0, 0, -1, 0, -1, 0, 0],
      index: [0, 1, 2, 3, 4, 5],
      uvs: [0, 0, 1, 0, 0, 1, 0.5, 0.5, 0.6, 0.6, 0.7, 0.7],
    });
    const { mesh, report } = merged(weldByDistance(base, 'all-visible', 0.001));
    const position = mesh.attributes.get('position')!.array;
    expect(position[0]).toBeCloseTo(0.0002, 6);
    expect(position[9]).toBeCloseTo(0.0002, 6);
    expect(position.length / 3).toBe(6);
    expect(report.keptAsSeams).toBe(1);
    expect(report.mergedVertices).toBe(0);
    expect(mesh.elementCount).toBe(1); // the two pieces now touch
  });

  it('R19 R21 a model whose only close vertices are seam twins at one position is left as it is and reports nothing to merge', () => {
    const seam = build({ positions: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, -1, 0, -1, 0, 0], index: [0, 1, 2, 3, 4, 5], uvs: [0, 0, 1, 0, 0, 1, 0.5, 0.5, 0.6, 0.6, 0.7, 0.7] });
    const outcome = merged(weldByDistance(seam, 'all-visible', 0.001));
    expect(outcome.mesh).toBe(seam);
    expect(describeMerge(outcome.report)).toBe('Nothing to merge.');
  });

  it('R20 does not follow chains: a vertex farther than the distance from the cluster start stays alone', () => {
    const chain = build({
      positions: [0, 0, 0, 0.0008, 0, 0, 0.0016, 0, 0, 5, 5, 0, 6, 5, 0, 5, 6, 0],
      index: [0, 3, 4, 1, 4, 5, 2, 5, 3],
      uvs: new Array(12).fill(0),
    });
    const { mesh } = merged(weldByDistance(chain, 'all-visible', 0.001));
    const position = mesh.attributes.get('position')!.array;
    const xs = Array.from({ length: position.length / 3 }, (_, i) => position[i * 3]!).filter((x) => x < 1).sort();
    expect(xs.length).toBe(2); // the first two fused to their centroid; the third is its own vertex
    expect(xs[0]).toBeCloseTo(0.0004, 6);
    expect(xs[1]).toBeCloseTo(0.0016, 6);
  });

  it('R20 removes a triangle that has two corners at one position', () => {
    const sliver = build({
      positions: [0, 0, 0, 0.0004, 0, 0, 0, 1, 0, 3, 0, 0, 4, 0, 0, 3, 1, 0],
      index: [0, 1, 2, 3, 4, 5],
      uvs: new Array(12).fill(0),
    });
    const { mesh, report } = merged(weldByDistance(sliver, 'all-visible', 0.001));
    expect(report.removedTriangles).toBe(1);
    expect(mesh.index.length / 3).toBe(1);
  });

  it('R20 R21 normals more than about 2.5 degrees apart keep the vertices separate; close ones fuse into the normalised sum', () => {
    const tilted = build({
      ...SPLIT_QUAD,
      normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0.2, 0, 0.98, 0, 0, 1, 0, 0, 1],
    });
    const { report } = merged(weldByDistance(tilted, 'all-visible', 0));
    expect(report.mergedVertices).toBe(1);
    expect(report.keptAsSeams).toBe(1);
    const near = build({ ...SPLIT_QUAD, normals: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0.01, 0, 0.9999, 0, 0, 1, 0, 0, 1] });
    const outcome = merged(weldByDistance(near, 'all-visible', 0));
    const normal = outcome.mesh.attributes.get('normal')!.array;
    for (let v = 0; v < normal.length / 3; v += 1) expect(Math.hypot(normal[v * 3]!, normal[v * 3 + 1]!, normal[v * 3 + 2]!)).toBeCloseTo(1, 5);
  });

  it('R21 never changes a UV value and compacts every attribute together', () => {
    const source = build(SPLIT_QUAD);
    const { mesh } = merged(weldByDistance(source, 'all-visible', 0));
    const uv = mesh.attributes.get('uv')!.array;
    expect(uv.length).toBe(8);
    expect(new Set(Array.from({ length: 4 }, (_, i) => `${uv[i * 2]},${uv[i * 2 + 1]}`))).toEqual(new Set(['0,0', '1,0', '0,1', '1,1']));
    expect(mesh.attributes.get('normal')!.array.length).toBe(12);
    expect([...source.attributes.get('uv')!.array]).toEqual(SPLIT_QUAD.uvs); // the input is untouched
  });

  it('R20 a model without UVs fuses on position and normal alone', () => {
    const { mesh } = merged(weldByDistance(build({ positions: SPLIT_QUAD.positions, index: SPLIT_QUAD.index, normals: FLAT }), 'all-visible', 0));
    expect(mesh.attributes.get('position')!.array.length / 3).toBe(4);
  });

  it('R19 acts only on the selected elements when there is a selection', () => {
    const twoQuads = build({
      positions: [...SPLIT_QUAD.positions, ...SPLIT_QUAD.positions.map((v, i) => (i % 3 === 0 ? v + 10 : v))],
      index: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
      uvs: [...SPLIT_QUAD.uvs!, ...SPLIT_QUAD.uvs!],
      normals: [...FLAT, ...FLAT],
    });
    expect(twoQuads.elementCount).toBe(2);
    const { mesh, report } = merged(weldByDistance(twoQuads, new Set([0]), 0));
    expect(report.mergedVertices).toBe(2);
    expect(mesh.attributes.get('position')!.array.length / 3).toBe(10);
  });

  it('R19 never merges a hidden element', () => {
    const { mesh, report } = merged(weldByDistance(build({ ...SPLIT_QUAD, hidden: [1, 1] }), 'all-visible', 0));
    expect(report.mergedVertices).toBe(0);
    expect(mesh.attributes.get('position')!.array.length / 3).toBe(6);
  });

  it('R19 refuses a merge that would leave the mesh without triangles', () => {
    const tiny = build({ positions: [0, 0, 0, 0.0002, 0, 0, 0, 0.0002, 0], index: [0, 1, 2], uvs: [0, 0, 0, 0, 0, 0] });
    const outcome = weldByDistance(tiny, 'all-visible', 0.001);
    expect(outcome).toEqual({ ok: false, reason: 'would-empty-mesh' });
  });

  it('R22 carries the hidden flags of the triangles that stay', () => {
    const sliver = build({
      positions: [0, 0, 0, 0.0004, 0, 0, 0, 1, 0, 3, 0, 0, 4, 0, 0, 3, 1, 0],
      index: [0, 1, 2, 3, 4, 5],
      uvs: new Array(12).fill(0),
      hidden: [0, 1],
    });
    const { mesh } = merged(weldByDistance(sliver, new Set([0, 1]), 0.001));
    expect([...mesh.hidden]).toEqual([1]);
  });
});

describe('R21 merge message', () => {
  it('R21 words the report with its numbers', () => {
    expect(describeMerge({ weldedPositions: 120, mergedVertices: 84, keptAsSeams: 36, removedTriangles: 14 })).toBe('Welded 120 vertices (84 merged, 36 kept as seams), removed 14 triangles.');
    expect(describeMerge({ weldedPositions: 0, mergedVertices: 0, keptAsSeams: 0, removedTriangles: 0 })).toBe('Nothing to merge.');
  });
});

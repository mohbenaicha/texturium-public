import { describe, expect, it } from 'vitest';
import type { UvLayout } from '../../../src/app/uv/readUvLayout';
import { buildUvEdges } from '../../../src/app/uv/uvEdges';

const layout = (uvs: number[], indices: number[]): UvLayout => ({ hasUvs: true, uvs, indices, overlap: null });

describe('buildUvEdges', () => {
  it('viewport-layout R7 a triangle gives its three edges as start and end points', () => {
    const edges = buildUvEdges(layout([0, 0, 1, 0, 0, 1], [0, 1, 2]));
    expect(Array.from(edges)).toEqual([0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 0, 0]);
  });

  it('viewport-layout R7 an edge two triangles share is drawn once', () => {
    // two triangles over a square share the diagonal 1-3: 5 edges, not 6
    const edges = buildUvEdges(layout([0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 3, 1, 2, 3]));
    expect(edges.length / 4).toBe(5);
  });

  it('viewport-layout R7 a trailing index pair that does not make a triangle is ignored', () => {
    expect(buildUvEdges(layout([0, 0, 1, 0, 0, 1], [0, 1, 2, 1, 2])).length / 4).toBe(3);
  });

  it('viewport-layout R7 a layout without triangles has no edges', () => {
    expect(buildUvEdges(layout([], [])).length).toBe(0);
  });
});

import { BufferGeometry, Float32BufferAttribute } from 'three';
import { describe, expect, it } from 'vitest';
import { findSharpEdges } from '../../../../../src/projection/engine/capture/outlines/findSharpEdges';

// Two triangles sharing the edge (0,0,0)-(1,0,0), unindexed, the second folded `foldDeg` out of the first one's plane.
function foldedPair(foldDeg: number): BufferGeometry {
  const fold = (foldDeg * Math.PI) / 180;
  const corners = [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, -Math.cos(fold), Math.sin(fold)];
  return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(corners, 3));
}

describe('findSharpEdges', () => {
  it('engine R10 outlines: an edge folded more than 60 degrees is sharp, and the open edges are not', () => {
    const edges = findSharpEdges(foldedPair(70));
    expect(edges).toHaveLength(6);
    expect([edges[0], edges[3]].sort()).toEqual([0, 1]);
    expect([edges[1], edges[2], edges[4], edges[5]]).toEqual([0, 0, 0, 0]);
  });

  it('engine R10 outlines: an edge folded less than 60 degrees is not sharp', () => {
    expect(findSharpEdges(foldedPair(50))).toHaveLength(0);
  });

  it('engine R10 outlines: an indexed geometry is read through its index', () => {
    const geometry = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1], 3));
    geometry.setIndex([0, 1, 2, 1, 0, 3]);
    expect(findSharpEdges(geometry)).toHaveLength(6);
  });
});

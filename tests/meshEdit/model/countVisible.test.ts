import { describe, expect, it } from 'vitest';
import { countVisible } from '../../../src/meshEdit/model/countVisible';

describe('countVisible', () => {
  it('R25 counts the triangles of the visible index and the vertices they use', () => {
    // two triangles sharing an edge: 4 vertices; the vertex 9 is not used by any visible triangle
    expect(countVisible([Uint32Array.from([0, 1, 2, 2, 1, 3])])).toEqual({ vertexCount: 4, triangleCount: 2 });
  });

  it('R25 adds the meshes up and counts the vertices of each mesh on its own', () => {
    expect(countVisible([Uint32Array.from([0, 1, 2]), Uint32Array.from([0, 1, 2, 2, 1, 3])])).toEqual({ vertexCount: 7, triangleCount: 3 });
  });

  it('R25 a mesh with every triangle hidden counts nothing', () => {
    expect(countVisible([new Uint32Array(0), Uint32Array.from([5, 6, 7])])).toEqual({ vertexCount: 3, triangleCount: 1 });
  });
});

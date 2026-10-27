import type { UvLayout } from './readUvLayout';

// The layout's triangle edges as start and end points in UV space (x0, y0, x1, y1, ...), an edge two triangles share once.
export function buildUvEdges({ uvs, indices }: UvLayout): Float32Array {
  const vertexCount = uvs.length / 2;
  const seen = new Set<number>();
  const edges: number[] = [];
  const add = (from: number, to: number): void => {
    const key = Math.min(from, to) * vertexCount + Math.max(from, to);
    if (seen.has(key)) return;
    seen.add(key);
    edges.push(uvs[2 * from]!, uvs[2 * from + 1]!, uvs[2 * to]!, uvs[2 * to + 1]!);
  };
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!;
    const b = indices[t + 1]!;
    const c = indices[t + 2]!;
    add(a, b);
    add(b, c);
    add(c, a);
  }
  return new Float32Array(edges);
}

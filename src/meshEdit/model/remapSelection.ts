import type { EditableMesh } from './editableMesh';

/**
 * R22: the elements of `to` that contain a triangle coming from a selected element of `from`.
 * `sourceTriangleOf[t]` = the triangle of `from` that triangle `t` of `to` stands for, or -1 when it has none.
 */
export function remapSelection(from: EditableMesh, to: EditableMesh, sourceTriangleOf: ArrayLike<number>, selected: ReadonlySet<number>): Set<number> {
  const result = new Set<number>();
  if (selected.size === 0) return result;
  const triangleCount = to.index.length / 3;
  for (let t = 0; t < triangleCount; t += 1) {
    const source = sourceTriangleOf[t]!;
    if (source >= 0 && selected.has(from.elementOfTriangle[source]!)) result.add(to.elementOfTriangle[t]!);
  }
  return result;
}

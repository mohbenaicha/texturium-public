export interface ElementLabels {
  ofTriangle: Int32Array; // local element id per triangle
  ofVertex: Int32Array; // local element id per vertex; -1 for a vertex no triangle uses
  count: number;
}

function findRoot(parent: Int32Array, start: number): number {
  let node = start;
  while (parent[node] !== node) {
    parent[node] = parent[parent[node]!]!;
    node = parent[node]!;
  }
  return node;
}

/** Elements: triangles joined through welded vertices. Ids are numbered by each element's first triangle. */
export function labelElements(index: Uint32Array, weldId: Int32Array): ElementLabels {
  let welds = 0;
  for (let v = 0; v < weldId.length; v += 1) welds = Math.max(welds, weldId[v]! + 1);
  const parent = Int32Array.from({ length: welds }, (_, i) => i);
  const triangleCount = index.length / 3;
  for (let t = 0; t < triangleCount; t += 1) {
    const a = findRoot(parent, weldId[index[t * 3]!]!);
    const b = findRoot(parent, weldId[index[t * 3 + 1]!]!);
    const c = findRoot(parent, weldId[index[t * 3 + 2]!]!);
    parent[b] = a;
    parent[c] = a;
  }
  const idOfRoot = new Int32Array(welds).fill(-1);
  const ofTriangle = new Int32Array(triangleCount);
  let count = 0;
  for (let t = 0; t < triangleCount; t += 1) {
    const root = findRoot(parent, weldId[index[t * 3]!]!);
    if (idOfRoot[root]! < 0) {
      idOfRoot[root] = count;
      count += 1;
    }
    ofTriangle[t] = idOfRoot[root]!;
  }
  const ofVertex = new Int32Array(weldId.length);
  for (let v = 0; v < weldId.length; v += 1) ofVertex[v] = idOfRoot[findRoot(parent, weldId[v]!)]!;
  return { ofTriangle, ofVertex, count };
}

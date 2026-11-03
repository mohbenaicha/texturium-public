/** R25: the vertex and triangle counts of the visible model, from each mesh's visible index; a vertex only a hidden triangle used is not counted (the engine's loader drops it, R30). */
export function countVisible(visibleIndexes: readonly ArrayLike<number>[]): { vertexCount: number; triangleCount: number } {
  let vertexCount = 0;
  let triangleCount = 0;
  for (const index of visibleIndexes) {
    triangleCount += index.length / 3;
    let highest = -1;
    for (let i = 0; i < index.length; i += 1) if (index[i]! > highest) highest = index[i]!;
    const used = new Uint8Array(highest + 1);
    for (let i = 0; i < index.length; i += 1) {
      if (used[index[i]!] === 0) vertexCount += 1;
      used[index[i]!] = 1;
    }
  }
  return { vertexCount, triangleCount };
}

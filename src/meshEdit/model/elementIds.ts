/** Selection and picking use one id per element across all meshes: a running offset per mesh, starting at 1 so 0 is the background. */
export function buildElementOffsets(meshes: readonly { elementCount: number }[]): number[] {
  const offsets: number[] = [];
  let next = 1;
  for (const mesh of meshes) {
    offsets.push(next);
    next += mesh.elementCount;
  }
  return offsets;
}

export function splitElementId(id: number, offsets: readonly number[]): { mesh: number; local: number } {
  let mesh = 0;
  while (mesh + 1 < offsets.length && offsets[mesh + 1]! <= id) mesh += 1;
  return { mesh, local: id - offsets[mesh]! };
}

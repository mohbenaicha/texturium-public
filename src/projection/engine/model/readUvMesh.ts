import type { LoadedModel } from './modelTypes';

// The mesh as plain arrays, for pure functions elsewhere (normal-map R7: only positions, uvs and triangles are read). No scene object leaves the engine.
export interface UvMeshCopy {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

/** A copy of the model's positions, first UV set and triangle indices; null when it has no UVs. */
export function readUvMesh(model: LoadedModel): UvMeshCopy | null {
  const position = model.geometry.getAttribute('position');
  const uv = model.geometry.getAttribute('uv');
  if (model.meshRecord.uvSource === 'none' || uv === undefined || position === undefined) return null;
  const positions = new Float32Array(position.count * 3);
  const uvs = new Float32Array(position.count * 2);
  for (let v = 0; v < position.count; v += 1) {
    positions[v * 3] = position.getX(v);
    positions[v * 3 + 1] = position.getY(v);
    positions[v * 3 + 2] = position.getZ(v);
    uvs[v * 2] = uv.getX(v);
    uvs[v * 2 + 1] = uv.getY(v);
  }
  const index = model.geometry.getIndex();
  const indices = new Uint32Array(index === null ? position.count : index.count);
  for (let i = 0; i < indices.length; i += 1) indices[i] = index === null ? i : index.getX(i);
  return { positions, uvs, indices };
}

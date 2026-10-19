import type { LoadedModel, UvOverlapReport } from '../../projection/engine';

export interface UvLayout {
  hasUvs: boolean;
  uvs: ArrayLike<number>; // u, v per vertex
  indices: ArrayLike<number>; // three vertex numbers per triangle
  overlap: UvOverlapReport | null; // null when the model has no UVs
}

const EMPTY: ArrayLike<number> = new Float32Array(0);

// Takes what the UV tab needs out of an engine model: the UV numbers, the triangles, and the overlap report (only checked when there are UVs).
export function readUvLayout(model: LoadedModel, checkUvOverlap: (model: LoadedModel) => UvOverlapReport): UvLayout {
  const uv = model.geometry.getAttribute('uv');
  const index = model.geometry.index;
  if (model.meshRecord.uvSource === 'none' || !uv || !index) return { hasUvs: false, uvs: EMPTY, indices: EMPTY, overlap: null };
  return { hasUvs: true, uvs: uv.array, indices: index.array, overlap: checkUvOverlap(model) };
}

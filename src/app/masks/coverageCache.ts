import type { UvMesh } from '../../generation/normal/uprightTypes';
import { rasterizeIslandCoverage } from '../../uvCoverage/rasterizeIslandCoverage';

export interface CoverageCache {
  /** The island coverage of `model` at `size` x `size`, made once per (model object, size); null with no model or a model with no UV layout. */
  coverageFor(model: object | null, size: number, readMesh: (model: object) => UvMesh | null): Uint8Array | null;
  dispose(): void;
}

/**
 * Mask-bake-session R3: one entry, the last (model object, size). A new model object (a model load, Generate UV), a new size or dispose drops it, so the bytes held are
 * at most one n-byte plane. The mesh is read only when the plane is made.
 */
export function createCoverageCache(): CoverageCache {
  let entry: { model: object; size: number; coverage: Uint8Array } | null = null;
  return {
    coverageFor(model, size, readMesh) {
      if (model === null) return null;
      if (entry !== null && entry.model === model && entry.size === size) return entry.coverage;
      entry = null;
      const mesh = readMesh(model);
      if (mesh === null) return null;
      const coverage = rasterizeIslandCoverage(mesh, size);
      entry = { model, size, coverage };
      return coverage;
    },
    dispose() {
      entry = null;
    },
  };
}

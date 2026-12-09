import type { BufferGeometry, Vector3 } from 'three';

// 'none' = the mesh has no UVs yet (generation is blocked until ensureUvs runs, engine R45).
type UvSource ='file' | 'generated' | 'none';

export interface UnwrapOptions {
  resolution: 512 | 1024 | 2048 | 4096 | 8192;
  paddingTexels: number;
}

export const DEFAULT_UNWRAP_OPTIONS: UnwrapOptions = { resolution: 2048, paddingTexels: 3 };

export interface UnwrapReport {
  options: UnwrapOptions;
  vertsBefore: number;
  vertsAfter: number;
  ms: number;
  library: string;
  libraryVersion: string;
}

// Mirrored by `projects/records/meshRecord.ts` (the engine may not import from projects); a type test keeps the two the same shape (materialgen-prep R67).
export interface MeshRecord {
  id: string;
  name: string;
  vertexCount: number;
  triangleCount: number;
  uvSource: UvSource;
  unwrap?: UnwrapReport;
}

export interface LoadedModel {
  geometry: BufferGeometry;
  meshRecord: MeshRecord;
  bounds: { center: Vector3; radius: number };
}

export interface UvOverlapReport {
  overlappingAreaPct: number;
  mirroredIslands: number;
  warnings: string[];
}

import type { BufferGeometry, Vector3 } from 'three';

// 'none' = the mesh has no UVs yet (generation is blocked until ensureUvs runs, engine R45).
export type UvSource = 'file' | 'generated' | 'none';

export interface UnwrapOptions {
  resolution: 1024 | 2048 | 4096;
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

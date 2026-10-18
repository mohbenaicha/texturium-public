import type { UnwrapOptions } from './modelTypes';

// Pinned to the installed xatlasjs; a test compares it with node_modules/xatlasjs/package.json.
export const XATLAS_LIBRARY_VERSION = '0.2.0';

// xatlas stores indices as 16-bit values on both sides of the WASM boundary.
const MAX_VERTICES = 65535;

export interface XAtlasMeshResult {
  index: ArrayLike<number>;
  oldIndexes: ArrayLike<number>;
  vertex: { vertices: Float32Array; coords1: Float32Array };
  vertexCount: number;
}

type MaybeAsync<T> = T | Promise<T>;

// The part of xatlasjs's Api that unwrapMesh uses. Calls may be remote (Web Worker over comlink), so results may be promises.
export interface XAtlasApi {
  createAtlas(): MaybeAsync<void>;
  addMesh(indices: Uint32Array, positions: Float32Array, normals: null, coords: null, meshObj: unknown): MaybeAsync<unknown>;
  generateAtlas(
    chartOptions: object,
    packOptions: object,
    returnMeshes: boolean,
  ): MaybeAsync<{ meshes: XAtlasMeshResult[] }>;
  destroyAtlas(): MaybeAsync<void>;
}

export interface UnwrapRequest {
  positions: Float32Array;
  indices: Uint32Array;
  options: UnwrapOptions;
}

export interface UnwrapOutput {
  positions: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  // for each new vertex, the index of the original vertex it was split from
  oldIndexes: Uint32Array;
  ms: number;
}

export class UnwrapLimitError extends Error {
  override name = 'UnwrapLimitError';
}

function packOptionsFor({ resolution, paddingTexels }: UnwrapOptions): object {
  return {
    resolution,
    padding: paddingTexels,
    bilinear: true,
    blockAlign: false,
    bruteForce: false,
    createImage: false,
    maxChartSize: 0,
    rotateCharts: true,
    rotateChartsToAxis: true,
    texelsPerUnit: 0,
  };
}

export async function unwrapMesh(api: XAtlasApi, request: UnwrapRequest): Promise<UnwrapOutput> {
  const vertsBefore = request.positions.length / 3;
  if (vertsBefore > MAX_VERTICES) {
    throw new UnwrapLimitError(
      `The model has too many vertices to unwrap (${vertsBefore}; the limit is ${MAX_VERTICES}).`,
    );
  }
  const start = performance.now();
  await api.createAtlas();
  try {
    await api.addMesh(request.indices, request.positions, null, null, 'model');
    const atlas = await api.generateAtlas({}, packOptionsFor(request.options), true);
    const mesh = atlas.meshes[0];
    if (!mesh) throw new Error('xatlas returned no mesh');
    if (mesh.vertexCount > MAX_VERTICES) {
      throw new UnwrapLimitError(
        `Unwrapping would create too many vertices (${mesh.vertexCount}; the limit is ${MAX_VERTICES}).`,
      );
    }
    return {
      positions: mesh.vertex.vertices,
      uvs: mesh.vertex.coords1,
      indices: Uint32Array.from(mesh.index),
      oldIndexes: Uint32Array.from(mesh.oldIndexes),
      ms: performance.now() - start,
    };
  } finally {
    await api.destroyAtlas();
  }
}

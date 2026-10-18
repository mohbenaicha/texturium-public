import { BufferAttribute, BufferGeometry } from 'three';
import type { Result } from '../errors';
import type { ProgressHooks } from '../hooks';
import type { LoadedModel, UnwrapOptions } from './modelTypes';
import type { UnwrapOutput, UnwrapRequest } from './unwrapMesh';
import { XATLAS_LIBRARY_VERSION } from './unwrapMesh';

export type UnwrapRunner = (request: UnwrapRequest, hooks: ProgressHooks) => Promise<UnwrapOutput>;

// Loaded on first use so the worker and comlink stay out of code that never unwraps.
const runInWorker: UnwrapRunner = async (request, hooks) => {
  const { runUnwrapInXAtlasWorker } = await import('./runUnwrapInXAtlasWorker');
  return runUnwrapInXAtlasWorker(request, hooks);
};

function isAbort(error: unknown, hooks: ProgressHooks): boolean {
  return hooks.signal?.aborted === true || (error instanceof Error && error.name === 'AbortError');
}

function buildUnwrappedGeometry(model: LoadedModel, output: UnwrapOutput): BufferGeometry {
  const vertexCount = output.positions.length / 3;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(output.positions, 3));
  geometry.setAttribute('uv', new BufferAttribute(output.uvs, 2));
  const sourceNormals = model.geometry.getAttribute('normal');
  if (sourceNormals) {
    const normals = new Float32Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i += 1) {
      const old = output.oldIndexes[i]!;
      normals[i * 3] = sourceNormals.getX(old);
      normals[i * 3 + 1] = sourceNormals.getY(old);
      normals[i * 3 + 2] = sourceNormals.getZ(old);
    }
    geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  }
  geometry.setIndex(new BufferAttribute(output.indices, 1));
  return geometry;
}

// R3, R46, R47: generates a new UV layout, replacing any UVs the model has. The caller decides when this is allowed
// (no UVs yet, or the user confirmed a re-unwrap); the model passed in is not modified.
export async function ensureUvs(
  model: LoadedModel,
  options: UnwrapOptions,
  hooks: ProgressHooks = {},
  runUnwrap: UnwrapRunner = runInWorker,
): Promise<Result<LoadedModel>> {
  if (hooks.signal?.aborted) return { ok: false, error: { code: 'aborted', message: 'Unwrap cancelled.' } };

  const request: UnwrapRequest = {
    positions: new Float32Array(model.geometry.getAttribute('position').array as Float32Array),
    indices: new Uint32Array(model.geometry.index!.array),
    options,
  };
  let output: UnwrapOutput;
  try {
    output = await runUnwrap(request, hooks);
  } catch (error) {
    if (isAbort(error, hooks)) return { ok: false, error: { code: 'aborted', message: 'Unwrap cancelled.' } };
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof Error && error.name === 'UnwrapLimitError') {
      return { ok: false, error: { code: 'model-invalid', message } };
    }
    return { ok: false, error: { code: 'internal', message: 'Generating UVs failed.', detail: message } };
  }

  const geometry = buildUnwrappedGeometry(model, output);
  const vertexCount = geometry.getAttribute('position').count;
  return {
    ok: true,
    value: {
      geometry,
      meshRecord: {
        ...model.meshRecord,
        vertexCount,
        uvSource: 'generated',
        unwrap: {
          options,
          vertsBefore: model.meshRecord.vertexCount,
          vertsAfter: vertexCount,
          ms: output.ms,
          library: 'xatlasjs',
          libraryVersion: XATLAS_LIBRARY_VERSION,
        },
      },
      bounds: { center: model.bounds.center.clone(), radius: model.bounds.radius },
    },
  };
}

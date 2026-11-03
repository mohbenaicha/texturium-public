import {
  BufferAttribute,
  BufferGeometry,
  MeshBasicMaterial,
  type InterleavedBufferAttribute,
  type Mesh,
  type Object3D,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { flagsFromRanges, readHiddenMarks } from '../../../meshEdit/model/hiddenMarks';
import { removeHiddenTriangles } from '../../../meshEdit/model/removeHiddenTriangles';
import type { Result } from '../errors';
import type { LoadedModel } from './modelTypes';

// The engine needs geometry only. Materials and textures are replaced by a plain material so no image is decoded.
function createGeometryOnlyLoader(): GLTFLoader {
  const loader = new GLTFLoader();
  loader.register(() => ({ name: 'engine-geometry-only', loadMaterial: () => Promise.resolve(new MeshBasicMaterial()) }));
  return loader;
}

// Quantized or interleaved attributes are decoded to plain Float32 so every later stage sees one layout.
function toFloat32Attribute(
  attribute: BufferAttribute | InterleavedBufferAttribute | undefined,
  itemSize: number,
): BufferAttribute | undefined {
  if (!attribute) return undefined;
  if (attribute instanceof BufferAttribute && attribute.array instanceof Float32Array) return attribute;
  const values = new Float32Array(attribute.count * itemSize);
  for (let i = 0; i < attribute.count; i += 1) {
    values[i * itemSize] = attribute.getX(i);
    values[i * itemSize + 1] = attribute.getY(i);
    if (itemSize === 3) values[i * itemSize + 2] = attribute.getZ(i);
  }
  return new BufferAttribute(values, itemSize);
}

// One mesh as world-space geometry holding exactly position, normal, (uv) and a Uint32 index.
function extractMeshGeometry(mesh: Mesh): BufferGeometry {
  mesh.updateWorldMatrix(true, false);
  const source = mesh.geometry;
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', toFloat32Attribute(source.getAttribute('position'), 3)!.clone());
  const uv = toFloat32Attribute(source.getAttribute('uv'), 2);
  if (uv) geometry.setAttribute('uv', uv.clone());
  const normal = toFloat32Attribute(source.getAttribute('normal'), 3);
  if (normal) geometry.setAttribute('normal', normal.clone());
  const vertexCount = geometry.getAttribute('position').count;
  const indices = source.index
    ? Uint32Array.from(source.index.array)
    : Uint32Array.from({ length: vertexCount }, (_, i) => i);
  geometry.setIndex(new BufferAttribute(indices, 1));
  if (!normal) geometry.computeVertexNormals();
  geometry.applyMatrix4(mesh.matrixWorld);
  // A mirroring transform (negative determinant) reverses every triangle's winding; swap two corners to restore it.
  if (mesh.matrixWorld.determinant() < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const second = indices[i + 1]!;
      indices[i + 1] = indices[i + 2]!;
      indices[i + 2] = second;
    }
  }
  return geometry;
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;

// The engine never touches the network (contracts.md): a buffer that points at a file instead of the embedded BIN chunk
// (or a data: URI) cannot be read, so it is refused up front rather than handed to the loader's fetch.
function findExternalBufferUri(glb: ArrayBuffer): string | undefined {
  if (glb.byteLength < 20) return undefined;
  const view = new DataView(glb);
  if (view.getUint32(0, true) !== GLB_MAGIC || view.getUint32(16, true) !== JSON_CHUNK) return undefined;
  const length = view.getUint32(12, true);
  if (20 + length > glb.byteLength) return undefined;
  try {
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(glb, 20, length))) as { buffers?: { uri?: unknown }[] };
    for (const buffer of json.buffers ?? []) {
      if (typeof buffer.uri === 'string' && !buffer.uri.startsWith('data:')) return buffer.uri;
    }
  } catch {
    return undefined; // not valid JSON: the loader reports it
  }
  return undefined;
}

function collectMeshes(root: Object3D): Mesh[] {
  const meshes: Mesh[] = [];
  root.traverse((object) => {
    if ((object as Mesh).isMesh) meshes.push(object as Mesh);
  });
  return meshes;
}

function invalid(message: string, detail?: string): Result<LoadedModel> {
  return { ok: false, error: { code: 'model-invalid', message, ...(detail === undefined ? {} : { detail }) } };
}

interface LoadModelOptions {
  includeHidden?: boolean; // mesh edit R30: Generate UV and the edit mode read the whole model, hidden triangles included
}

export async function loadModel(glb: ArrayBuffer, options: LoadModelOptions = {}): Promise<Result<LoadedModel>> {
  const externalUri = findExternalBufferUri(glb);
  if (externalUri !== undefined) {
    return invalid('This model refers to an external file. Export it as a single self-contained GLB.', externalUri);
  }
  let scene: Object3D;
  try {
    scene = (await createGeometryOnlyLoader().parseAsync(glb, '')).scene;
  } catch (error) {
    return invalid('This file is not a readable GLB model.', error instanceof Error ? error.message : String(error));
  }
  scene.updateMatrixWorld(true);

  const meshes = collectMeshes(scene);
  if (meshes.length === 0) return invalid('The model contains no mesh.');
  const withUvs = meshes.filter((mesh) => mesh.geometry.getAttribute('uv') !== undefined).length;
  if (withUvs !== 0 && withUvs !== meshes.length) {
    return invalid('Some meshes in this model have UVs and some do not. Give every mesh UVs, or remove them all.');
  }

  const hiddenRanges = options.includeHidden ? new Map() : readHiddenMarks(scene.userData);
  const parts = meshes
    .map(extractMeshGeometry)
    .map((part, ordinal) => (hiddenRanges.has(ordinal) ? removeHiddenTriangles(part, flagsFromRanges(hiddenRanges.get(ordinal), part.index!.count / 3)) : part))
    .filter((part) => part.index!.count > 0);
  if (parts.length === 0) return invalid('Every part of this model is hidden.');
  const geometry = parts.length === 1 ? parts[0]! : mergeGeometries(parts, false);
  if (!geometry) return invalid('The meshes in this model could not be combined.');

  geometry.computeBoundingSphere();
  const sphere = geometry.boundingSphere!;
  const vertexCount = geometry.getAttribute('position').count;
  return {
    ok: true,
    value: {
      geometry,
      meshRecord: {
        id: crypto.randomUUID(),
        name: meshes[0]!.name || 'model',
        vertexCount,
        triangleCount: geometry.index!.count / 3,
        uvSource: withUvs > 0 ? 'file' : 'none',
      },
      bounds: { center: sphere.center.clone(), radius: sphere.radius },
    },
  };
}

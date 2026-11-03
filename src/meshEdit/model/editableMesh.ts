import type { BufferGeometry } from 'three';
import { buildWeldTopology } from './buildWeldTopology';
import { labelElements } from './labelElements';

export interface VertexAttribute {
  array: Float32Array;
  itemSize: number;
}

export interface EditableMesh {
  meshOrdinal: number; // index among the model's meshes in traversal order; the key of the hidden table
  attributes: Map<string, VertexAttribute>; // `position` always; everything as plain Float32
  index: Uint32Array; // the full index, hidden triangles included
  hidden: Uint8Array; // 1 per hidden triangle
  radius: number; // of the model, the unit of the weld tolerance
  weldId: Int32Array;
  elementOfTriangle: Int32Array;
  elementOfVertex: Int32Array;
  elementCount: number;
}

function toFloat32(attribute: BufferGeometry['attributes'][string]): VertexAttribute {
  const itemSize = attribute.itemSize;
  const array = new Float32Array(attribute.count * itemSize);
  const reads = [(i: number) => attribute.getX(i), (i: number) => attribute.getY(i), (i: number) => attribute.getZ(i), (i: number) => attribute.getW(i)];
  for (let i = 0; i < attribute.count; i += 1) for (let k = 0; k < itemSize; k += 1) array[i * itemSize + k] = reads[k]!(i);
  return { array, itemSize };
}

/** Finds the welded topology again after positions or the index changed. */
export function withTopology(mesh: Omit<EditableMesh, 'weldId' | 'elementOfTriangle' | 'elementOfVertex' | 'elementCount'>): EditableMesh {
  const weldId = buildWeldTopology(mesh.attributes.get('position')!.array, mesh.radius);
  const labels = labelElements(mesh.index, weldId);
  return { ...mesh, weldId, elementOfTriangle: labels.ofTriangle, elementOfVertex: labels.ofVertex, elementCount: labels.count };
}

/** An editable copy of a geometry: its own arrays, every attribute as Float32, the full index. */
export function makeEditableMesh(geometry: BufferGeometry, meshOrdinal: number, hidden: Uint8Array | undefined, radius: number): EditableMesh {
  const attributes = new Map<string, VertexAttribute>();
  for (const [name, attribute] of Object.entries(geometry.attributes)) attributes.set(name, toFloat32(attribute));
  const vertexCount = geometry.getAttribute('position').count;
  const index = geometry.index ? Uint32Array.from(geometry.index.array) : Uint32Array.from({ length: vertexCount }, (_, i) => i);
  return withTopology({ meshOrdinal, attributes, index, hidden: hidden ?? new Uint8Array(index.length / 3), radius });
}

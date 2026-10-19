import { BufferGeometry, Float32BufferAttribute, Vector3 } from 'three';
import type { LoadedModel, UvOverlapReport } from '../../src/projection/engine/model/modelTypes';
import type { UvLayout } from '../../src/app/uv/readUvLayout';

const BOUNDS = { center: new Vector3(), radius: 1 };

// Two triangles making a unit quad; UVs run over the unit square.
export function quadModel(withUvs = true): LoadedModel {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], 3));
  if (withUvs) geometry.setAttribute('uv', new Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  geometry.setIndex([0, 1, 2, 0, 2, 3]);
  return {
    geometry,
    meshRecord: { id: 'm', name: 'Quad', vertexCount: 4, triangleCount: 2, uvSource: withUvs ? 'file' : 'none' },
    bounds: BOUNDS,
  };
}

export const CLEAN_OVERLAP: UvOverlapReport = { overlappingAreaPct: 0, mirroredIslands: 0, warnings: [] };

export function quadLayout(overlap: UvOverlapReport | null = CLEAN_OVERLAP): UvLayout {
  return { hasUvs: true, uvs: new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), indices: new Uint32Array([0, 1, 2, 0, 2, 3]), overlap };
}

export const NO_UV_LAYOUT: UvLayout = { hasUvs: false, uvs: new Float32Array(0), indices: new Uint32Array(0), overlap: null };

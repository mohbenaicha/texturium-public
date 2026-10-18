import { SphereGeometry, Vector3 } from 'three';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';

// A unit sphere with UVs and normals: exact geometry for blend tests (the normal at a point is the point itself).
export function createSphereModel(): LoadedModel {
  const geometry = new SphereGeometry(1, 96, 64);
  return {
    geometry,
    meshRecord: {
      id: 'sphere',
      name: 'sphere',
      vertexCount: geometry.getAttribute('position').count,
      triangleCount: geometry.index!.count / 3,
      uvSource: 'file',
    },
    bounds: { center: new Vector3(0, 0, 0), radius: 1 },
  };
}

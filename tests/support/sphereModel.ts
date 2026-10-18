import { CircleGeometry, SphereGeometry, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { LoadedModel } from '../../src/projection/engine/model/modelTypes';

// The unit sphere plus a disc (radius 0.8) at z = 1.6 facing +z: the front camera looks at the disc, not at the sphere behind it.
export function createOccludedSphereModel(): LoadedModel {
  const disc = new CircleGeometry(0.8, 48);
  disc.translate(0, 0, 1.6);
  const geometry = mergeGeometries([new SphereGeometry(1, 96, 64), disc], false);
  return {
    geometry,
    meshRecord: {
      id: 'occluded-sphere',
      name: 'occluded sphere',
      vertexCount: geometry.getAttribute('position').count,
      triangleCount: geometry.index!.count / 3,
      uvSource: 'file',
    },
    bounds: { center: new Vector3(0, 0, 0), radius: 1.8 },
  };
}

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

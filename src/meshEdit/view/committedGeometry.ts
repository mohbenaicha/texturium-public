import type { GeometryReplacement } from '../../viewport/modelHost';
import { fullGeometryOf } from './buildEditedAsset';
import type { SessionMesh } from './sessionState';

/**
 * R25: the session's meshes as the shown model takes them over after Apply: per mesh its ordinal, a geometry with every triangle and the hidden flags (undefined when none is hidden).
 * The geometries are views of the session's arrays, so they stay valid after the session ends.
 */
export function committedGeometry(meshes: readonly SessionMesh[]): GeometryReplacement[] {
  return meshes.map((sm) => ({
    ordinal: sm.mesh.meshOrdinal,
    full: fullGeometryOf(sm.mesh),
    hidden: sm.mesh.hidden.some((flag) => flag === 1) ? sm.mesh.hidden : undefined,
  }));
}

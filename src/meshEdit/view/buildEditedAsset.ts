import { BufferAttribute, BufferGeometry, Scene } from 'three';
import type { EditableMesh } from '../model/editableMesh';
import { MESH_EDIT_KEY, writeHiddenMarks } from '../model/hiddenMarks';
import type { ModelAsset } from '../../viewport/loadModelAsset';
import type { SessionMesh } from './sessionState';

// Views of the session's arrays: the exporter reads them and nothing is copied.
export function fullGeometryOf(mesh: EditableMesh): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, { array, itemSize }] of mesh.attributes) geometry.setAttribute(name, new BufferAttribute(array, itemSize));
  geometry.setIndex(new BufferAttribute(mesh.index, 1));
  return geometry;
}

/**
 * R25: the edited model as a Scene for the exporter. `scratch` is a fresh load of the stored file with every triangle (not the shown model, whose
 * materials carry the viewport's looks and whose node tree carries overlays): its meshes get the session's geometry, matched by mesh ordinal,
 * and the hidden marks go in the scene's extras. The scratch asset's root is emptied into the scene; the caller disposes the asset afterwards.
 */
export function buildEditedScene(scratch: ModelAsset, meshes: readonly SessionMesh[]): Scene {
  for (const sm of meshes) {
    const record = scratch.meshes.find((candidate) => candidate.ordinal === sm.mesh.meshOrdinal);
    if (!record) throw new Error('The stored model no longer matches the model being edited.');
    record.mesh.geometry = fullGeometryOf(sm.mesh);
  }
  const scene = new Scene();
  scene.userData = { ...scratch.root.userData };
  delete scene.userData[MESH_EDIT_KEY];
  const marks = writeHiddenMarks(meshes.map((sm) => ({ meshOrdinal: sm.mesh.meshOrdinal, hidden: sm.mesh.hidden })));
  if (marks) scene.userData[MESH_EDIT_KEY] = marks;
  while (scratch.root.children.length > 0) scene.add(scratch.root.children[0]!);
  return scene;
}

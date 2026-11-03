import type { Scene } from 'three';
import type { loadModel } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import { editedModelBlobKey } from '../../projects/records/blobKeys';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { exportSceneGlb } from '../../viewport/exportSceneGlb';
import type { loadModelAsset } from '../../viewport/loadModelAsset';
import type { EditSession } from '../view/editCommands';
import { meshEditFailure, type MeshEditResult } from './meshEditError';

export interface ApplyDeps {
  store: Pick<ProjectStore, 'loadProject' | 'readBlob' | 'writeBlob' | 'deleteBlob' | 'replaceProjectModel'>;
  engine: { loadModel: typeof loadModel };
  loadModelAsset: typeof loadModelAsset;
  exportScene: typeof exportSceneGlb;
  session: Pick<EditSession, 'hasChanges' | 'buildEditedScene' | 'meshes'>;
  newId(): string;
}

const MODEL_MIME = 'model/gltf-binary';

const sameList = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((name, i) => name === b[i]);

/**
 * R24-R26: exports the edited model, checks it kept the material list, stores it as a new model file and points the project at it.
 * The file is written before the record is changed and deleted again if that fails, so a failure leaves the project as it was.
 */
export async function applyMeshEdits(projectId: string, deps: ApplyDeps): Promise<MeshEditResult<{ project: ProjectRecord; changed: boolean }>> {
  const loaded = await deps.store.loadProject(projectId);
  if (!loaded.ok) return meshEditFailure('store-failed', loaded.error.message);
  const project = loaded.value;
  if (!deps.session.hasChanges()) return { ok: true, value: { project, changed: false } };
  if (deps.session.meshes().every((sm) => sm.mesh.hidden.every((flag) => flag === 1))) {
    return meshEditFailure('all-hidden', 'Every part of the model is hidden. Show something before applying.');
  }

  const stored = await deps.store.readBlob(projectId, project.modelBlobKey);
  const sourceBytes = stored === null ? null : await stored.arrayBuffer().catch(() => null);
  if (sourceBytes === null) return meshEditFailure('store-failed', 'The model file for this project could not be read.');

  // The edit goes onto a fresh copy of the stored file, never the shown model (its materials carry the viewport's looks, its tree the overlays).
  const scratch = await deps.loadModelAsset(sourceBytes.slice(0), { includeHidden: true });
  if (!scratch.ok) return meshEditFailure('export-failed', 'The stored model could not be read again, so nothing was saved.');
  const sourceMaterials = scratch.value.materials.map((material) => material.name);
  let exported: Awaited<ReturnType<typeof deps.exportScene>>;
  let edited: Scene | null = null;
  try {
    edited = deps.session.buildEditedScene(scratch.value);
    exported = await deps.exportScene(edited, sourceBytes);
  } catch (error) {
    return meshEditFailure('export-failed', `The model could not be saved${error instanceof Error ? `: ${error.message}` : '.'}`);
  } finally {
    while (edited !== null && edited.children.length > 0) scratch.value.root.add(edited.children[0]!); // the edited scene took the meshes: dispose frees what hangs on the scratch root
    scratch.value.dispose();
  }
  if (!exported.ok) {
    if (exported.lostExtensions.length > 0) return meshEditFailure('extension-lost', `This model uses ${exported.lostExtensions.join(', ')}, which cannot be saved after editing.`);
    return meshEditFailure('export-failed', exported.error.message);
  }

  // Read the result back: it must load, keep the material list (the slots count by position) and give the counts of the visible model.
  const reloaded = await deps.loadModelAsset(exported.value.slice(0), { includeHidden: true });
  if (!reloaded.ok) return meshEditFailure('export-failed', 'The edited model could not be read back, so nothing was saved.');
  const writtenMaterials = reloaded.value.materials.map((material) => material.name);
  reloaded.value.dispose();
  if (!sameList(writtenMaterials, sourceMaterials)) return meshEditFailure('materials-changed', 'Editing would change the model\'s materials, so nothing was saved.');
  const model = await deps.engine.loadModel(exported.value.slice(0));
  if (!model.ok) return meshEditFailure('export-failed', model.error.message);
  const { vertexCount, triangleCount } = model.value.meshRecord;
  model.value.geometry.dispose();

  const modelBlobKey = editedModelBlobKey(deps.newId());
  const written = await deps.store.writeBlob(projectId, modelBlobKey, new Blob([exported.value], { type: MODEL_MIME }));
  if (!written.ok) return meshEditFailure('store-failed', written.error.message);
  const replaced = await deps.store.replaceProjectModel(projectId, {
    modelBlobKey,
    mesh: { ...project.mesh, vertexCount, triangleCount },
    slots: 'keep',
    ...(project.originalModelBlobKey === undefined ? { originalModelBlobKey: project.modelBlobKey } : {}),
  });
  if (!replaced.ok) {
    await deps.store.deleteBlob(projectId, modelBlobKey);
    return meshEditFailure('store-failed', replaced.error.message);
  }
  const committed = await deps.store.loadProject(projectId);
  if (!committed.ok) return meshEditFailure('store-failed', committed.error.message);
  return { ok: true, value: { project: committed.value, changed: true } };
}

import type { loadModel } from '../../projection/engine';
import type { ProjectStore } from '../../projects/ProjectStore';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import { meshEditFailure, type MeshEditResult } from './meshEditError';

export interface RestoreDeps {
  store: Pick<ProjectStore, 'loadProject' | 'readBlob' | 'replaceProjectModel'>;
  engine: { loadModel: typeof loadModel };
}

/**
 * R26: points the project at its original model again and forgets the original; the store deletes the edited file it leaves.
 * Slots are kept as they are. The original is read and checked first, so a missing or broken file changes nothing.
 */
export async function restoreOriginalModel(projectId: string, deps: RestoreDeps): Promise<MeshEditResult<ProjectRecord>> {
  const loaded = await deps.store.loadProject(projectId);
  if (!loaded.ok) return meshEditFailure('store-failed', loaded.error.message);
  const project = loaded.value;
  const originalKey = project.originalModelBlobKey;
  if (originalKey === undefined) return meshEditFailure('no-original', 'This project has no original model to restore.');

  const stored = await deps.store.readBlob(projectId, originalKey);
  const bytes = stored === null ? null : await stored.arrayBuffer().catch(() => null);
  if (bytes === null) return meshEditFailure('store-failed', 'The original model file could not be read.');
  const model = await deps.engine.loadModel(bytes);
  if (!model.ok) return meshEditFailure('store-failed', 'The original model file could not be loaded.');
  const { vertexCount, triangleCount, uvSource } = model.value.meshRecord;
  model.value.geometry.dispose();

  // The file only says whether it has UVs; a model that was unwrapped before the first edit keeps being recorded as generated.
  const kept = uvSource !== 'none' && project.mesh.uvSource === 'generated' ? 'generated' : uvSource;
  const replaced = await deps.store.replaceProjectModel(projectId, {
    modelBlobKey: originalKey,
    mesh: { ...project.mesh, vertexCount, triangleCount, uvSource: kept },
    slots: 'keep',
    originalModelBlobKey: null,
  });
  if (!replaced.ok) return meshEditFailure('store-failed', replaced.error.message);
  const committed = await deps.store.loadProject(projectId);
  if (!committed.ok) return meshEditFailure('store-failed', committed.error.message);
  return { ok: true, value: committed.value };
}

import type { Scene } from 'three';
import type { ProjectStore } from '../../projects/ProjectStore';
import { editedModelBlobKey } from '../../projects/records/blobKeys';
import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { exportSceneGlb } from '../../viewport/exportSceneGlb';
import type { loadModelAsset } from '../../viewport/loadModelAsset';
import { countVisible } from '../model/countVisible';
import type { EditSession } from '../view/editCommands';
import { meshEditFailure, type MeshEditResult } from './meshEditError';
import type { PreparedApply } from './preparedApply';

export interface ApplyDeps {
  store: Pick<ProjectStore, 'loadProject' | 'readBlob' | 'writeBlob' | 'deleteBlob' | 'replaceProjectModel'>;
  loadModelAsset: typeof loadModelAsset;
  exportScene: typeof exportSceneGlb;
  session: Pick<EditSession, 'hasChanges' | 'buildEditedScene' | 'meshes'>;
  newId(): string;
}

/** The edits as a scene ready to be exported and stored (R25, R33): everything taken from the session, so the session can end while the file is stored. */
export interface EditedModelJob {
  project: ProjectRecord; // the record the edits started from
  sourceBytes: ArrayBuffer;
  edited: Scene;
  counts: { vertexCount: number; triangleCount: number }; // of the visible model (R13)
  exported: ArrayBuffer | null; // the file once exporting worked: a retry does not export again
  dispose(): void; // frees the copy of the model the scene was built from; harmless when repeated
}

export type BegunApply = { kind: 'unchanged'; project: ProjectRecord } | { kind: 'ready'; job: EditedModelJob };

const MODEL_MIME = 'model/gltf-binary';

/**
 * R24, R25: checks that there is something to apply and builds the edited scene from the session. Reads nothing when `prepared` (the record, the stored file and the
 * copy of the model read while the mode was open) is given. The copy in `prepared` is freed here unless it ends up in the returned job.
 */
export async function beginApply(projectId: string, deps: Pick<ApplyDeps, 'store' | 'loadModelAsset' | 'session'>, prepared: PreparedApply | null = null): Promise<MeshEditResult<BegunApply>> {
  const freePrepared = (): void => prepared?.scratch.dispose();
  const loaded = prepared ? { ok: true as const, value: prepared.project } : await deps.store.loadProject(projectId);
  if (!loaded.ok) return meshEditFailure('store-failed', loaded.error.message);
  const project = loaded.value;
  if (!deps.session.hasChanges()) {
    freePrepared();
    return { ok: true, value: { kind: 'unchanged', project } };
  }
  if (deps.session.meshes().every((sm) => sm.mesh.hidden.every((flag) => flag === 1))) {
    freePrepared();
    return meshEditFailure('all-hidden', 'Every part of the model is hidden. Show something before applying.');
  }

  let sourceBytes: ArrayBuffer | null;
  if (prepared) sourceBytes = prepared.sourceBytes;
  else {
    const stored = await deps.store.readBlob(projectId, project.modelBlobKey);
    sourceBytes = stored === null ? null : await stored.arrayBuffer().catch(() => null);
  }
  if (sourceBytes === null) return meshEditFailure('store-failed', 'The model file for this project could not be read.');

  // The edit goes onto a fresh copy of the stored file, never the shown model (its materials carry the viewport's looks, its tree the overlays).
  const scratch = prepared ? { ok: true as const, value: prepared.scratch } : await deps.loadModelAsset(sourceBytes.slice(0), { includeHidden: true });
  if (!scratch.ok) return meshEditFailure('export-failed', 'The stored model could not be read again, so nothing was saved.');
  let edited: Scene;
  try {
    edited = deps.session.buildEditedScene(scratch.value);
  } catch (error) {
    scratch.value.dispose();
    return meshEditFailure('export-failed', `The model could not be saved${error instanceof Error ? `: ${error.message}` : '.'}`);
  }
  const job: EditedModelJob = {
    project,
    sourceBytes,
    edited,
    counts: countVisible(deps.session.meshes().map((sm) => sm.shown.index!.array)),
    exported: null,
    dispose() {
      while (edited.children.length > 0) scratch.value.root.add(edited.children[0]!); // the edited scene took the meshes: dispose frees what hangs on the scratch root
      scratch.value.dispose();
    },
  };
  return { ok: true, value: { kind: 'ready', job } };
}

/**
 * R25, R26: exports the edited scene (once), stores it as a new model file and points the project at it (the file is not read back).
 * The file is written before the record is changed and deleted again if that fails, so a failure leaves the project as it was; the job stays usable for a retry.
 */
export async function storeEditedModel(projectId: string, deps: Pick<ApplyDeps, 'store' | 'exportScene' | 'newId'>, job: EditedModelJob): Promise<MeshEditResult<{ project: ProjectRecord }>> {
  if (job.exported === null) {
    let exported: Awaited<ReturnType<typeof deps.exportScene>>;
    try {
      exported = await deps.exportScene(job.edited, job.sourceBytes, { keepSourceImages: true }); // R25: the file's pictures are carried over, not encoded again
    } catch (error) {
      return meshEditFailure('export-failed', `The model could not be saved${error instanceof Error ? `: ${error.message}` : '.'}`);
    }
    if (!exported.ok) {
      if (exported.lostExtensions.length > 0) return meshEditFailure('extension-lost', `This model uses ${exported.lostExtensions.join(', ')}, which cannot be saved after editing.`);
      return meshEditFailure('export-failed', exported.error.message);
    }
    job.exported = exported.value;
    job.dispose(); // the pictures are in the file: the copy of the model is not needed any more
  }

  const { project, counts } = job;
  const modelBlobKey = editedModelBlobKey(deps.newId());
  const written = await deps.store.writeBlob(projectId, modelBlobKey, new Blob([job.exported], { type: MODEL_MIME }));
  if (!written.ok) return meshEditFailure('store-failed', written.error.message);
  const replaced = await deps.store.replaceProjectModel(projectId, {
    modelBlobKey,
    mesh: { ...project.mesh, ...counts },
    slots: 'keep',
    ...(project.originalModelBlobKey === undefined ? { originalModelBlobKey: project.modelBlobKey } : {}),
  });
  if (!replaced.ok) {
    await deps.store.deleteBlob(projectId, modelBlobKey);
    return meshEditFailure('store-failed', replaced.error.message);
  }
  const committed = await deps.store.loadProject(projectId);
  if (!committed.ok) return meshEditFailure('store-failed', committed.error.message);
  return { ok: true, value: { project: committed.value } };
}

/** R24-R26 in one go: begins and stores, freeing everything it made. The app begins, shows the edits, then stores (R33). */
export async function applyMeshEdits(projectId: string, deps: ApplyDeps, prepared: PreparedApply | null = null): Promise<MeshEditResult<{ project: ProjectRecord; changed: boolean }>> {
  const begun = await beginApply(projectId, deps, prepared);
  if (!begun.ok) return begun;
  if (begun.value.kind === 'unchanged') return { ok: true, value: { project: begun.value.project, changed: false } };
  const { job } = begun.value;
  try {
    const stored = await storeEditedModel(projectId, deps, job);
    return stored.ok ? { ok: true, value: { project: stored.value.project, changed: true } } : stored;
  } finally {
    job.dispose();
  }
}

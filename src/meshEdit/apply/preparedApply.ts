import type { ProjectRecord } from '../../projects/records/projectRecords';
import type { ModelAsset } from '../../viewport/loadModelAsset';
import type { ApplyDeps } from './applyMeshEdits';

/** What Apply needs that does not depend on the edits: the project record, the stored file and a copy of its model with every triangle. */
export interface PreparedApply {
  project: ProjectRecord;
  sourceBytes: ArrayBuffer;
  scratch: ModelAsset;
}

export interface ApplyPreparation {
  take(): Promise<PreparedApply | null>; // once: the prepared work, or null when it failed, was already taken or was discarded; the taker frees `scratch`
  discard(): void; // the mode ended without Apply: frees the copy of the model, also when it is still being prepared
}

/**
 * R25: reading the stored model and decoding its pictures is the slow part of Apply, and none of it depends on the edits, so it runs while the mode is open
 * and Apply only exports and swaps. A failure is not reported here: Apply then reads for itself and reports what is wrong.
 */
export function startPreparingApply(projectId: string, deps: Pick<ApplyDeps, 'store' | 'loadModelAsset'>): ApplyPreparation {
  let given = false;
  let discarded = false;
  const ready: Promise<PreparedApply | null> = prepare(projectId, deps).then((prepared) => {
    if (prepared !== null && discarded) {
      prepared.scratch.dispose();
      return null;
    }
    return prepared;
  });
  return {
    async take() {
      if (given || discarded) return null;
      given = true;
      return ready;
    },
    discard() {
      discarded = true;
      if (given) return;
      void ready.then((prepared) => prepared?.scratch.dispose());
    },
  };
}

async function prepare(projectId: string, deps: Pick<ApplyDeps, 'store' | 'loadModelAsset'>): Promise<PreparedApply | null> {
  try {
    const loaded = await deps.store.loadProject(projectId);
    if (!loaded.ok) return null;
    const stored = await deps.store.readBlob(projectId, loaded.value.modelBlobKey);
    const sourceBytes = stored === null ? null : await stored.arrayBuffer();
    if (sourceBytes === null) return null;
    const scratch = await deps.loadModelAsset(sourceBytes.slice(0), { includeHidden: true });
    return scratch.ok ? { project: loaded.value, sourceBytes, scratch: scratch.value } : null;
  } catch {
    return null;
  }
}

import type { ProjectRecord } from '../../projects/records/projectRecords';
import { storeEditedModel, type ApplyDeps, type EditedModelJob } from './applyMeshEdits';
import type { MeshEditSaveState } from './saveState';

export type SaveChoice = 'retry' | 'discard' | 'abandon'; // abandon: the view is gone, nobody is left to choose

interface SaveAppliedEditsOptions {
  projectId: string;
  deps: Pick<ApplyDeps, 'store' | 'exportScene' | 'newId'>;
  job: EditedModelJob;
  state: Pick<MeshEditSaveState, 'fail' | 'retry' | 'finish'>;
  askChoice(): Promise<SaveChoice>; // after a failure: waits for the person
  onStored(project: ProjectRecord): Promise<void>; // the file is stored and the project points at it
  onDiscarded(): Promise<void>; // the edits are dropped: show the stored model again
}

/**
 * R33: stores the edited model that is already on screen. A failure is told to the person (state), who retries with the same edits or discards them.
 * Resolves true once the file is stored, false when the edits were dropped.
 */
export async function saveAppliedEdits({ projectId, deps, job, state, askChoice, onStored, onDiscarded }: SaveAppliedEditsOptions): Promise<boolean> {
  for (;;) {
    const stored = await storeEditedModel(projectId, deps, job);
    if (stored.ok) {
      job.dispose();
      await onStored(stored.value.project);
      state.finish();
      return true;
    }
    state.fail(stored.error.message);
    const choice = await askChoice();
    if (choice === 'retry') {
      state.retry();
      continue;
    }
    job.dispose();
    if (choice === 'discard') await onDiscarded();
    state.finish();
    return false;
  }
}

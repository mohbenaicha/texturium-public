import type { RunError } from '../../generation';
import type { ProjectStore } from '../../projects/ProjectStore';
import { runErrorFromStore } from '../generateRunErrors';

// Mode R35: removes one saved set (its files, brush tiles, record, its id in the project and its baked texture) with the store. Returns the failure, or null.
export async function runDeleteSet(setId: string, projectId: string, store: Pick<ProjectStore, 'deleteSet'>): Promise<RunError | null> {
  const result = await store.deleteSet(setId, projectId);
  return result.ok ? null : runErrorFromStore(result.error);
}

import { migrateProjectRecord } from '../records/migrateProjectRecord';
import type { ProjectRecord } from '../records/projectRecords';
import type { BlobStore } from '../storage/BlobStore';
import { StoreAbort, type ProjectsDatabase, type RecordTransaction } from '../storage/indexedDbRecords';
import { storeFailure, type StoreResult } from '../storeError';

// What every store operation works with. The id and clock are passed in so tests can fix them.
export interface StoreContext {
  database: ProjectsDatabase;
  blobs: BlobStore;
  newId(): string;
  now(): Date;
}

export const storeSucceeded: StoreResult<void> = { ok: true, value: undefined };

export const timestampOf = (context: StoreContext): string => context.now().toISOString();

/** Inside database work: the value of a successful result, or stop the work (undoing its writes) with the failure. */
export function valueOrAbort<T>(result: StoreResult<T>): T {
  if (!result.ok) throw new StoreAbort(result.error);
  return result.value;
}

export const abortNotFound = (what: string): never => {
  throw new StoreAbort(storeFailure('not-found', `That ${what} no longer exists.`).error);
};

/** The stored project, checked and upgraded; stops the work with not-found, corrupt or schema-too-new. */
export async function readProjectOrAbort(tx: RecordTransaction, projectId: string): Promise<ProjectRecord> {
  const raw = await tx.get('projects', projectId);
  if (raw === undefined) return abortNotFound('project');
  return valueOrAbort(migrateProjectRecord(raw));
}

/** Records a change to the project (moves it to the top of the list); does nothing when the project is not readable. */
export async function touchProject(tx: RecordTransaction, context: StoreContext, projectId: string, change: (project: ProjectRecord) => ProjectRecord = (project) => project): Promise<void> {
  const raw = await tx.get('projects', projectId);
  if (raw === undefined) return;
  const loaded = migrateProjectRecord(raw);
  if (!loaded.ok) return;
  await tx.put('projects', { ...change(loaded.value), updatedAt: timestampOf(context) });
}

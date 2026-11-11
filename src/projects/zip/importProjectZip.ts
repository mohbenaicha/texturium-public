import type { ProjectRecord } from '../records/projectRecords';
import { storeFailure, type StoreError, type StoreResult } from '../storeError';
import { createZipEntryProcessor, type ImportTarget } from './processZipEntry';
import { describeFailure, readZipEntries } from './readZipEntries';
import { findChecksumProblem, hasEndRecord } from './verifyZipChecksums';

export type { ImportTarget } from './processZipEntry';

interface ImportOptions {
  newId?: () => string; // for the fresh ids of the project and its sets; a uuid by default
  appId?: string; // only a zip made by this app is accepted; none = the projection app's own zips
}

/**
 * Reads a project zip a chunk at a time (one entry in memory at a time) and stores it as a new project: its files first, then the records in one transaction.
 * Anything wrong with the zip is `corrupt` (or `schema-too-new`) with the reason, and nothing is left behind. `onProgress(done, total)` counts entries.
 */
export async function importProjectZip(store: ImportTarget, source: ReadableStream<Uint8Array>, onProgress?: (done: number, total: number) => void, options: ImportOptions = {}): Promise<StoreResult<ProjectRecord>> {
  const processor = createZipEntryProcessor(store, options.newId ?? (() => crypto.randomUUID()), onProgress, options.appId);
  const read = await readZipEntries(source, processor.process);
  let failure: StoreError | undefined = read.failure;
  let parts: Awaited<ReturnType<typeof processor.finish>> | undefined;

  if (!failure) {
    const problem = !processor.hasManifest() ? 'The zip has no manifest.' : !processor.isComplete() || read.open || !hasEndRecord(read.tail) ? 'The zip is cut off or incomplete.' : findChecksumProblem(read.checksums, read.tail, read.sourceBytes);
    if (problem !== null) failure = describeFailure(problem);
  }
  if (!failure) {
    try {
      parts = await processor.finish();
    } catch (error) {
      failure = describeFailure(error);
    }
  }

  const cleanUp = async (): Promise<void> => {
    const projectId = processor.writtenProjectId();
    if (projectId !== undefined) await store.deleteProjects([projectId]); // the id is fresh, so only this import's files are under it
  };
  if (failure || !parts) {
    await cleanUp();
    return { ok: false, error: failure ?? storeFailure('corrupt', 'The zip could not be imported.').error };
  }
  const restored = await store.restoreProject(parts);
  if (!restored.ok) await cleanUp();
  return restored;
}

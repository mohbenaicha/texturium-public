import type { RecordTransaction, StoreName } from '../storage/indexedDbRecords';
import type { StoreResult } from '../storeError';
import type { StoreContext } from './storeContext';

/** A file the record commit is about to name, under a key nothing points at yet. */
export interface NewFile {
  key: string;
  content: Blob;
}

/** What a record commit answers: its value, the files the new record no longer names, and whether the new files turned out to be unwanted. */
export interface CommitDecision<T> {
  value: T;
  obsoleteKeys: string[];
  discardNewFiles?: boolean;
}

/**
 * Writes the files in order, then commits the records in one transaction, so a record never names a file that is not stored.
 * A refused write or commit, or `discardNewFiles`, deletes the files written here, the newest first; a success deletes `obsoleteKeys`.
 * What a delete answers is ignored (a file that stays behind is a stray). Call it inside the picture-file queue, in the same job as the reads it depends on.
 */
export async function writeFilesThenCommit<T>(
  context: StoreContext,
  projectId: string,
  files: readonly NewFile[],
  stores: StoreName[],
  commit: (tx: RecordTransaction) => Promise<CommitDecision<T>>,
): Promise<StoreResult<T>> {
  const { database, blobs } = context;
  const writtenKeys: string[] = [];
  const deleteFiles = async (keys: readonly string[]): Promise<void> => {
    for (const key of keys) await blobs.delete(projectId, key);
  };
  const deleteWrittenFiles = () => deleteFiles([...writtenKeys].reverse());

  for (const { key, content } of files) {
    const written = await blobs.put(projectId, key, content);
    if (!written.ok) {
      await deleteWrittenFiles();
      return written;
    }
    writtenKeys.push(key);
  }
  const committed = await database.run(stores, 'readwrite', commit);
  if (!committed.ok) {
    await deleteWrittenFiles();
    return committed;
  }
  const { value, obsoleteKeys, discardNewFiles } = committed.value;
  if (discardNewFiles) await deleteWrittenFiles();
  else await deleteFiles(obsoleteKeys);
  return { ok: true, value };
}

import type { StoreResult } from '../storeError';

export interface ProjectFileStore {
  // blobs and thumbnails
  readBlob(projectId: string, key: string): Promise<Blob | null>;
  writeBlob(projectId: string, key: string, blob: Blob): Promise<StoreResult<void>>;
  /** Removes one file of the project; a file that is not there counts as removed. For a file written for a record update that then failed. */
  deleteBlob(projectId: string, key: string): Promise<StoreResult<void>>;
  saveThumbnail(projectId: string, jpeg: Blob): Promise<StoreResult<void>>;
}

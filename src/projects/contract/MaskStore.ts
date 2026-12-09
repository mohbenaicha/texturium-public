import type { ProjectMasksRecord } from '../records/projectMasksRecord';
import type { StoreResult } from '../storeError';

export interface MaskStore {
  /**
   * Mask-mode R13, R15: stores the project's masks record. With `labels`, the file at `record.labelsBlobKey` is written first, then the record, then the previous file is deleted;
   * without, the record alone changes and its file must already be stored. `null` removes the record and its file.
   */
  saveMasks(projectId: string, record: ProjectMasksRecord | null, labels?: Blob): Promise<StoreResult<void>>;
}

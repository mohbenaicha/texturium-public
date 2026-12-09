import type { MeshRecord } from '../../projection/engine';
import type { NewProjectInput, RestoreParts } from '../ProjectStore';
import type { ProjectRecord } from '../records/projectRecords';
import type { TextureSize } from '../../textureSize/textureSize';
import type { StoreResult } from '../storeError';

export interface ProjectRecordStore {
  // projects (listProjects, rename, delete and the thumbnail read come from SharedProjectStore)
  createProject(input: NewProjectInput): Promise<StoreResult<ProjectRecord>>;
  loadProject(id: string): Promise<StoreResult<ProjectRecord>>; // metadata only
  /** Writes the editable parts; set ids, pictures, slots, the thumbnail marker and the model fields (`modelBlobKey`, `originalModelBlobKey`, `mesh`) stay as stored. */
  saveProject(record: ProjectRecord): Promise<StoreResult<void>>;
  /**
   * Points the project at a model file already written with `writeBlob`, with its mesh record. By default every slot is cleared in the same step (generate R17, textures R19);
   * `slots: 'keep'` leaves them (mesh edit R25). Pictures stay. `originalModelBlobKey` sets the original (mesh edit R26), `null` clears it, absent keeps it.
   * The replaced file is deleted afterwards when it is an edit (`model-edit-` prefix), or, when the original is cleared, whatever it was; the original itself never is.
   */
  replaceProjectModel(projectId: string, model: { modelBlobKey: string; mesh: MeshRecord; slots?: 'keep' | 'clear'; originalModelBlobKey?: string | null; textureSizePx?: TextureSize }): Promise<StoreResult<void>>;
  // import
  /**
   * Writes a project, its sets and their tiles in one transaction, checked like stored records, with the current time as its last change and no thumbnail.
   * Refuses (corrupt) an id that is already in use; its files must already be stored under the project's id.
   */
  restoreProject(parts: RestoreParts): Promise<StoreResult<ProjectRecord>>;
}

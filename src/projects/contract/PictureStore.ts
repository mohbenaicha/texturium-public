import type { ClearSlotsScope, DeletePicturesResult, GeneratedPictureInput, PictureTarget } from '../ProjectStore';
import type { PictureRecord } from '../records/pictureRecords';
import type { StoreResult } from '../storeError';

export interface PictureStore {
  // pictures and slots (specs/app/textures/contracts.md)
  /** Stores the PNG as a new albedo picture and marks the set baked. Changes no slot and deletes nothing. */
  saveBake(setId: string, png: Blob, sizePx: number): Promise<StoreResult<PictureRecord>>;
  /** Stores the PNG as a new picture of the input's channel under a fresh id (normal-map R10). Changes no slot and deletes nothing. */
  saveGeneratedPicture(projectId: string, png: Blob, input: GeneratedPictureInput): Promise<StoreResult<PictureRecord>>;
  /** Mask-mode R14: gives an existing generated picture new contents under a new file key (new file, record commit, old file deleted); its id, slots and time stay. */
  rewriteGeneratedPicture(projectId: string, pictureId: string, png: Blob): Promise<StoreResult<void>>;
  /** Sets the picture's channel on every target in one step, replacing what those slots held. */
  applyPicture(projectId: string, pictureId: string, targets: PictureTarget[]): Promise<StoreResult<void>>;
  /** Removes override records only (by picture, by slot, or all); pictures and files stay. */
  clearSlots(projectId: string, scope: ClearSlotsScope): Promise<StoreResult<void>>;
  /** Per picture, in order: its slots and record in one step, then its file. Unknown ids are skipped; a missing file is not a failure. */
  deletePictures(projectId: string, pictureIds: string[], onProgress?: (done: number, total: number) => void): Promise<DeletePicturesResult>;
  /** Clears every slot (a re-unwrap, engine R47); pictures stay. */
  clearOverrides(projectId: string): Promise<StoreResult<void>>;
  /** Deletes `pictures/` files that no record lists (a crash can leave one). Call it when a project opens writable. */
  sweepOrphanPictures(projectId: string): Promise<StoreResult<{ deleted: number }>>;
}

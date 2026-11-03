import type { BrushTileRecord, LayerValues, MeshRecord } from '../projection/engine';
import type { AppSettingsRecord } from './records/appSettingsRecord';
import type { PictureChannel, PictureRecord } from './records/pictureRecords';
import type { GenerateSettingsRecord, ProjectRecord, ProjectSummary } from './records/projectRecords';
import type { SavedSetRecord } from './records/savedSetRecord';
import type { StorageEstimate } from './storage/storageHealth';
import type { StoreError, StoreResult } from './storeError';

export interface NewProjectInput {
  name: string;
  mesh: MeshRecord;
  model: Blob; // the GLB: the only copy of the model's own textures
  generate: GenerateSettingsRecord;
}

/** A material a picture is applied to, as the app listed it when the model was loaded. */
export interface PictureTarget {
  materialIndex: number;
  materialName: string;
}

export type ClearSlotsScope = { pictureIds: string[] } | { slots: { materialIndex: number; channel: PictureChannel }[] } | 'all';

/** How many pictures were deleted; on a failure `deleted` is how many went before it (those stay deleted). */
export type DeletePicturesResult = { ok: true; value: { deleted: number } } | { ok: false; error: StoreError; deleted: number };

/** What an export left out: pictures whose file was missing. */
export interface ExportOutcome {
  omittedPictures: number;
}

/** A whole project to put back as it is (a zip import): its records under their ids, and the edited tiles of its sets. */
export interface RestoreParts {
  project: ProjectRecord;
  sets: SavedSetRecord[];
  tiles: (BrushTileRecord & { setId: string })[];
}

/** A set as the caller makes it; the store adds the project and schema version. */
export type NewSetInput = Omit<SavedSetRecord, 'schemaVersion' | 'projectId'>;

// What the app stores (specs/app/projects/contracts.md). Persistence and storage estimate join in P10; zip export and import are functions over this interface (`zip/`).
export interface ProjectStore {
  // projects
  listProjects(): Promise<StoreResult<ProjectSummary[]>>; // newest change first
  createProject(input: NewProjectInput): Promise<StoreResult<ProjectRecord>>;
  loadProject(id: string): Promise<StoreResult<ProjectRecord>>; // metadata only
  /** Writes the editable parts; set ids, pictures, slots, the thumbnail marker and the model fields (`modelBlobKey`, `originalModelBlobKey`, `mesh`) stay as stored. */
  saveProject(record: ProjectRecord): Promise<StoreResult<void>>;
  /**
   * Points the project at a model file already written with `writeBlob`, with its mesh record. By default every slot is cleared in the same step (generate R17, textures R19);
   * `slots: 'keep'` leaves them (mesh edit R25). Pictures stay. `originalModelBlobKey` sets the original (mesh edit R26), `null` clears it, absent keeps it.
   * The replaced file is deleted afterwards when it is an edit (`model-edit-` prefix), or, when the original is cleared, whatever it was; the original itself never is.
   */
  replaceProjectModel(projectId: string, model: { modelBlobKey: string; mesh: MeshRecord; slots?: 'keep' | 'clear'; originalModelBlobKey?: string | null }): Promise<StoreResult<void>>;
  renameProject(id: string, name: string): Promise<StoreResult<void>>;
  /** Irreversible. Unknown ids are skipped; stops at the first failure. */
  deleteProjects(ids: string[], onProgress?: (done: number, total: number) => void): Promise<StoreResult<void>>;
  // sets
  saveSet(projectId: string, set: NewSetInput): Promise<StoreResult<void>>;
  loadSet(setId: string): Promise<StoreResult<SavedSetRecord>>;
  /** Files first, then tiles, record and the project's id of the set; pictures are never touched (textures R14). A failure while removing files keeps the record (some files may be gone). An unknown id succeeds; with `listedIn`, a project that still lists it loses the id (a row whose record is missing). */
  deleteSet(setId: string, listedIn?: string): Promise<StoreResult<void>>;
  /** Custom R20: deletes the files of `sets/<id>/` folders that no set record of the project backs (a crashed or failed keep leaves one); with `onlySetId`, only that folder. Call it when a project opens writable. */
  sweepOrphanSetFiles(projectId: string, onlySetId?: string): Promise<StoreResult<{ deleted: number }>>;
  /** Changed tiles only; a neutral tile (all 1.0) removes the stored one. */
  /** Patches `layerValues` only, so the store-owned `baked` and `status` stay as stored (the autosave of an open set). */
  saveLayerValues(setId: string, layerValues: LayerValues): Promise<StoreResult<void>>;
  saveBrushTiles(setId: string, tiles: BrushTileRecord[]): Promise<StoreResult<void>>;
  loadBrushTiles(setId: string): Promise<StoreResult<BrushTileRecord[]>>;
  markSetsNeedRebake(projectId: string): Promise<StoreResult<void>>;
  // pictures and slots (specs/app/textures/contracts.md)
  /** Stores the PNG as a new albedo picture and marks the set baked. Changes no slot and deletes nothing. */
  saveBake(setId: string, png: Blob, sizePx: number): Promise<StoreResult<PictureRecord>>;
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
  // blobs and thumbnails
  readBlob(projectId: string, key: string): Promise<Blob | null>;
  writeBlob(projectId: string, key: string, blob: Blob): Promise<StoreResult<void>>;
  /** Removes one file of the project; a file that is not there counts as removed. For a file written for a record update that then failed. */
  deleteBlob(projectId: string, key: string): Promise<StoreResult<void>>;
  saveThumbnail(projectId: string, jpeg: Blob): Promise<StoreResult<void>>;
  loadThumbnail(projectId: string): Promise<Blob | null>;
  // import
  /**
   * Writes a project, its sets and their tiles in one transaction, checked like stored records, with the current time as its last change and no thumbnail.
   * Refuses (corrupt) an id that is already in use; its files must already be stored under the project's id.
   */
  restoreProject(parts: RestoreParts): Promise<StoreResult<ProjectRecord>>;
  // app settings
  /** Always a record: defaults when none is stored or it cannot be read. */
  loadAppSettings(): Promise<AppSettingsRecord>;
  /** Merges the named top-level fields onto the stored settings. */
  saveAppSettings(patch: Partial<AppSettingsRecord>): Promise<StoreResult<void>>;
  // storage health
  /** True when the browser keeps (or has just agreed to keep) this origin's storage; false when it refuses, cannot say or has no such API. */
  requestPersistence(): Promise<boolean>;
  /** Bytes used and the quota, or null when the browser cannot say. */
  estimateStorage(): Promise<StorageEstimate | null>;
}

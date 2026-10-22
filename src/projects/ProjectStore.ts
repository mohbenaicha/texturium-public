import type { BrushTileRecord, LayerValues, MeshRecord } from '../projection/engine';
import type { AppSettingsRecord } from './records/appSettingsRecord';
import type { GenerateSettingsRecord, ProjectRecord, ProjectSummary, TextureChannel, TextureRecord } from './records/projectRecords';
import type { SavedSetRecord } from './records/savedSetRecord';
import type { StorageEstimate } from './storage/storageHealth';
import type { StoreResult } from './storeError';

export interface NewTextureInput {
  materialName: string;
  channel: TextureChannel;
  width: number;
  height: number;
  colorSpace: TextureRecord['colorSpace'];
  blob: Blob;
}

export interface NewProjectInput {
  name: string;
  mesh: MeshRecord;
  model: Blob; // the GLB
  textures: NewTextureInput[];
  generate: GenerateSettingsRecord;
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
  /** Writes the editable parts; set ids, baked textures, the thumbnail marker and the model fields (`modelBlobKey`, `mesh`, file textures) stay as stored. */
  saveProject(record: ProjectRecord): Promise<StoreResult<void>>;
  /** Points the project at a model file already written with `writeBlob`, with its mesh record, and drops the file textures of the old model (generate R17). */
  replaceProjectModel(projectId: string, model: { modelBlobKey: string; mesh: MeshRecord }): Promise<StoreResult<void>>;
  renameProject(id: string, name: string): Promise<StoreResult<void>>;
  /** Irreversible. Unknown ids are skipped; stops at the first failure. */
  deleteProjects(ids: string[], onProgress?: (done: number, total: number) => void): Promise<StoreResult<void>>;
  // sets
  saveSet(projectId: string, set: NewSetInput): Promise<StoreResult<void>>;
  loadSet(setId: string): Promise<StoreResult<SavedSetRecord>>;
  deleteSet(setId: string): Promise<StoreResult<void>>;
  /** Changed tiles only; a neutral tile (all 1.0) removes the stored one. */
  /** Patches `layerValues` only, so the store-owned `baked` and `status` stay as stored (the autosave of an open set). */
  saveLayerValues(setId: string, layerValues: LayerValues): Promise<StoreResult<void>>;
  saveBrushTiles(setId: string, tiles: BrushTileRecord[]): Promise<StoreResult<void>>;
  loadBrushTiles(setId: string): Promise<StoreResult<BrushTileRecord[]>>;
  markSetsNeedRebake(projectId: string): Promise<StoreResult<void>>;
  saveBake(setId: string, png: Blob, sizePx: number): Promise<StoreResult<TextureRecord>>;
  clearBakes(projectId: string): Promise<StoreResult<void>>;
  // blobs and thumbnails
  readBlob(projectId: string, key: string): Promise<Blob | null>;
  writeBlob(projectId: string, key: string, blob: Blob): Promise<StoreResult<void>>;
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

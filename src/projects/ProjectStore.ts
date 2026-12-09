import type { BrushTileRecord, MeshRecord } from '../projection/engine';
import type { MaskStore } from './contract/MaskStore';
import type { AppSettingsRecord } from './records/appSettingsRecord';
import type { NormalRecipeStore } from './contract/NormalRecipeStore';
import type { PictureStore } from './contract/PictureStore';
import type { ProjectFileStore } from './contract/ProjectFileStore';
import type { ProjectionSetStore } from './contract/ProjectionSetStore';
import type { ProjectRecordStore } from './contract/ProjectRecordStore';
import type { PictureChannel, PictureOrigin } from './records/pictureRecords';
import type { GenerateSettingsRecord, ProjectRecord } from './records/projectRecords';
import type { SavedSetRecord } from './records/savedSetRecord';
import type { TextureSize } from '../textureSize/textureSize';
import type { SharedProjectStore } from './SharedProjectStore';
import type { StoreError, StoreResult } from './storeError';

export interface NewProjectInput {
  name: string;
  mesh: MeshRecord;
  model: Blob; // the GLB: the only copy of the model's own textures
  generate: GenerateSettingsRecord;
  textureSizePx?: TextureSize; // projects R18
}

/** A material a picture is applied to, as the app listed it when the model was loaded. */
export interface PictureTarget {
  materialIndex: number;
  materialName: string;
}

/** A picture made by the generate step (normal-map R10) or by a masks bake (mask-mode R14): its channel, size as returned, and where it came from. */
export type GeneratedPictureInput = { width: number; height: number } & (
  | { channel: 'normal'; origin: Extract<PictureOrigin, { kind: 'generate' }> }
  | { channel: 'rough' | 'metal'; origin: Extract<PictureOrigin, { kind: 'masks' }> }
);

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
// The methods live in the role interfaces of `contract/`; app settings and storage health come from SharedProjectStore.
// Its `loadProject` is left out so that the record role's, which answers the projection record, is the only one.
/** A patch of the app settings, or one made from the stored record, which is then read and written in one transaction (custom-cameras R6). */
export type AppSettingsChange = Partial<AppSettingsRecord> | ((current: AppSettingsRecord) => Partial<AppSettingsRecord>);

export interface ProjectStore extends Omit<SharedProjectStore, 'loadProject'>, ProjectRecordStore, ProjectFileStore, ProjectionSetStore, PictureStore, MaskStore, NormalRecipeStore {
  saveAppSettings(change: AppSettingsChange): Promise<StoreResult<void>>;
}

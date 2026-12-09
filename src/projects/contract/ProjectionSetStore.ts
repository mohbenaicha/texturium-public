import type { BrushTileRecord, LayerValues } from '../../projection/engine';
import type { NewSetInput } from '../ProjectStore';
import type { MaskMatch } from '../records/maskPlanRecord';
import type { SavedSetRecord } from '../records/savedSetRecord';
import type { StoreResult } from '../storeError';

export interface ProjectionSetStore {
  // sets
  saveSet(projectId: string, set: NewSetInput): Promise<StoreResult<void>>;
  loadSet(setId: string): Promise<StoreResult<SavedSetRecord>>;
  /** Files first, then tiles, record and the project's id of the set; pictures are never touched (textures R14). A failure while removing files keeps the record (some files may be gone). An unknown id succeeds; with `listedIn`, a project that still lists it loses the id (a row whose record is missing). */
  deleteSet(setId: string, listedIn?: string): Promise<StoreResult<void>>;
  /** Custom R20: deletes the files of `sets/<id>/` folders that no set record of the project backs (a crashed or failed keep leaves one); with `onlySetId`, only that folder. Call it when a project opens writable. */
  sweepOrphanSetFiles(projectId: string, onlySetId?: string): Promise<StoreResult<{ deleted: number }>>;
  /** Patches `layerValues` only, so the store-owned `baked` and `status` stay as stored (the autosave of an open set). */
  saveLayerValues(setId: string, layerValues: LayerValues): Promise<StoreResult<void>>;
  /** Patches `maxAngleDeg` only (engine R55), for the autosave of an open set; a value outside 10..90 or not finite is `corrupt`. */
  saveMaxAngle(setId: string, maxAngleDeg: number): Promise<StoreResult<void>>;
  /** Patches `maskPlan.matches` of a mask set only (mask-mode R21): one match per component, or `corrupt`. */
  saveMaskMatches(setId: string, matches: MaskMatch[]): Promise<StoreResult<void>>;
  /** Changed tiles only; a neutral tile (all 1.0) removes the stored one. */
  saveBrushTiles(setId: string, tiles: BrushTileRecord[]): Promise<StoreResult<void>>;
  loadBrushTiles(setId: string): Promise<StoreResult<BrushTileRecord[]>>;
  markSetsNeedRebake(projectId: string): Promise<StoreResult<void>>;
  /** Mask-mode R16: marks the set ready and baked at `sizePx`, without making a picture (a masks bake). */
  markSetBaked(setId: string, sizePx: number): Promise<StoreResult<void>>;
}

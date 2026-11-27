// P4-S3: type-level pins of the store roles; `npm run typecheck` is what fails here.
import { describe, expectTypeOf, it } from 'vitest';
import type { MaskStore } from '../../../src/projects/contract/MaskStore';
import type { NormalRecipeStore } from '../../../src/projects/contract/NormalRecipeStore';
import type { PictureStore } from '../../../src/projects/contract/PictureStore';
import type { ProjectFileStore } from '../../../src/projects/contract/ProjectFileStore';
import type { ProjectionSetStore } from '../../../src/projects/contract/ProjectionSetStore';
import type { ProjectRecordStore } from '../../../src/projects/contract/ProjectRecordStore';
import type { ProjectStore } from '../../../src/projects/ProjectStore';
import type { ProjectRecord } from '../../../src/projects/records/projectRecords';
import type { SharedProjectStore } from '../../../src/projects/SharedProjectStore';
import type { StoreResult } from '../../../src/projects/storeError';

type RecordNames = 'createProject' | 'loadProject' | 'saveProject' | 'replaceProjectModel' | 'restoreProject';
type FileNames = 'readBlob' | 'writeBlob' | 'deleteBlob' | 'saveThumbnail';
type SetNames =
  | 'saveSet' | 'loadSet' | 'deleteSet' | 'sweepOrphanSetFiles' | 'saveLayerValues' | 'saveMaxAngle' | 'saveMaskMatches' | 'saveBrushTiles' | 'loadBrushTiles' | 'markSetsNeedRebake'
  | 'markSetBaked';
type PictureNames = 'saveBake' | 'saveGeneratedPicture' | 'rewriteGeneratedPicture' | 'applyPicture' | 'clearSlots' | 'deletePictures' | 'clearOverrides' | 'sweepOrphanPictures';
type MaskNames = 'saveMasks';
type NormalRecipeNames = 'attachNormalRecipe' | 'saveNormalEdit';
/** The names of SharedProjectStore that no role declares. */
type SharedOnlyNames = 'listProjects' | 'renameProject' | 'deleteProjects' | 'loadThumbnail' | 'loadAppSettings' | 'saveAppSettings' | 'requestPersistence' | 'estimateStorage';

describe('S3 project store roles', () => {
  it('S3.1 each role declares exactly its methods', () => {
    expectTypeOf<keyof ProjectRecordStore>().toEqualTypeOf<RecordNames>();
    expectTypeOf<keyof ProjectFileStore>().toEqualTypeOf<FileNames>();
    expectTypeOf<keyof ProjectionSetStore>().toEqualTypeOf<SetNames>();
    expectTypeOf<keyof PictureStore>().toEqualTypeOf<PictureNames>();
    expectTypeOf<keyof MaskStore>().toEqualTypeOf<MaskNames>();
    expectTypeOf<keyof NormalRecipeStore>().toEqualTypeOf<NormalRecipeNames>();
  });

  it('S3.2 the project store has exactly the role and shared method names', () => {
    expectTypeOf<keyof ProjectStore>().toEqualTypeOf<RecordNames | FileNames | SetNames | PictureNames | MaskNames | NormalRecipeNames | SharedOnlyNames>();
  });

  it('S3.2 the project store is a shared project store whose loadProject answers the projection record', () => {
    expectTypeOf<ProjectStore>().toExtend<SharedProjectStore>();
    expectTypeOf<ReturnType<ProjectStore['loadProject']>>().toEqualTypeOf<Promise<StoreResult<ProjectRecord>>>();
  });
});

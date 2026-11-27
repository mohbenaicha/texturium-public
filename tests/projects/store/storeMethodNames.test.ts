// P4-S3: the project store offers the same methods however its interface is declared.
import { describe, expect, it } from 'vitest';
import { createTestStore } from './storeFixtures';

const METHOD_NAMES = [
  'applyPicture',
  'attachNormalRecipe',
  'clearOverrides',
  'clearSlots',
  'createProject',
  'deleteBlob',
  'deletePictures',
  'deleteProjects',
  'deleteSet',
  'estimateStorage',
  'listProjects',
  'loadAppSettings',
  'loadBrushTiles',
  'loadProject',
  'loadSet',
  'loadThumbnail',
  'markSetBaked',
  'markSetsNeedRebake',
  'readBlob',
  'renameProject',
  'replaceProjectModel',
  'requestPersistence',
  'restoreProject',
  'rewriteGeneratedPicture',
  'saveAppSettings',
  'saveBake',
  'saveBrushTiles',
  'saveGeneratedPicture',
  'saveLayerValues',
  'saveMaskMatches',
  'saveMasks',
  'saveMaxAngle',
  'saveNormalEdit',
  'saveProject',
  'saveSet',
  'saveThumbnail',
  'sweepOrphanPictures',
  'sweepOrphanSetFiles',
  'writeBlob',
];

describe('S3 project store methods', () => {
  it('S3.2 the browser project store has exactly the pinned method names', async () => {
    const { store } = await createTestStore();
    expect(Object.keys(store).sort()).toEqual(METHOD_NAMES);
    for (const value of Object.values(store)) expect(typeof value).toBe('function');
  });
});

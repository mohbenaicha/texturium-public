import type { NormalRecipeRecord } from '../../projects/records/normalRecipeRecord';
import type { PictureRecord } from '../../projects/records/pictureRecords';
import type { EnterContext } from './decideRowEnter';

/** What the app knows when a row asks whether Enter is allowed (normal-reauthor R2). */
export interface EnterScene {
  modelLoaded: boolean;
  canWrite: boolean;
  projectionOpen: boolean;
  panelOpen: boolean;
  taskRunning: boolean;
  uvSource: 'none' | string; // the model's UV source; 'none' means no UV layout
  pictures: readonly PictureRecord[];
  recipes: readonly NormalRecipeRecord[];
}

/**
 * Turns the scene into the table's inputs. The project record lists every file it holds, so row 8 reads "the record holds the picture"; a file that is listed but gone is found while the panel loads.
 */
export function buildEnterContext(scene: EnterScene, pictureId: string): EnterContext {
  const picture = scene.pictures.find((candidate) => candidate.id === pictureId);
  const recipe = scene.recipes.find((candidate) => candidate.pictureId === pictureId);
  return {
    modelLoaded: scene.modelLoaded,
    projectReadOnly: !scene.canWrite,
    projectionOpen: scene.projectionOpen,
    panelOpen: scene.panelOpen,
    generationRunning: scene.taskRunning,
    modelHasUvs: scene.uvSource !== 'none',
    pictureSide: picture === undefined ? 0 : Math.max(picture.width, picture.height),
    pictureFilePresent: picture !== undefined,
    baseFile: recipe === undefined ? 'no-recipe' : 'present',
  };
}

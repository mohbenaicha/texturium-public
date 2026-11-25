import { PANEL_MAX_SIDE } from '../../normalRecipe/reauthorParams';
import { MESSAGE_FILE_MISSING } from './reauthorTypes';

/** Everything the Enter rules read (normal-reauthor R2); the app gathers it, this file only decides. */
export interface EnterContext {
  modelLoaded: boolean;
  projectReadOnly: boolean; // open in another tab
  projectionOpen: boolean; // a projection set is open
  panelOpen: boolean; // the normal panel
  generationRunning: boolean;
  modelHasUvs: boolean;
  pictureSide: number; // the larger of width and height
  pictureFilePresent: boolean; // in the project's blob list
  baseFile: 'no-recipe' | 'present' | 'missing'; // the recipe's base file, when the picture has a recipe
}

export type EnterDecision = { enabled: true } | { enabled: false; reason: string };

/** R2: the first row of the table that holds decides; none: enabled. */
export function decideRowEnter(context: EnterContext): EnterDecision {
  const refused = (reason: string): EnterDecision => ({ enabled: false, reason });
  if (!context.modelLoaded) return refused('Load a model first.');
  if (context.projectReadOnly) return refused('This project is open in another tab.');
  if (context.projectionOpen) return refused('Exit the projection first.');
  if (context.panelOpen) return refused('Close the normal panel first.');
  if (context.generationRunning) return refused('Wait for the current task to finish.');
  if (!context.modelHasUvs) return refused('This model has no UV layout.');
  if (context.pictureSide > PANEL_MAX_SIDE) return refused('This normal map is too large to edit.');
  if (!context.pictureFilePresent || context.baseFile === 'missing') return refused(MESSAGE_FILE_MISSING);
  return { enabled: true };
}

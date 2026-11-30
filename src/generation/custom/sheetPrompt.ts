import { IMAGE_CLOSING, IMAGE_OPENING, describeReferences } from '../prompts/framePrompt';
import type { MapRecipe } from '../prompts/mapRecipes';
import { describeViewMarks } from '../prompts/viewMarksWording';
import { listPlanCameras, type PlanCameraName } from './planCameras';

// Custom generation R14, R27: the wording that is specific to a sheet.

export interface TilePlacement {
  camera: number; // core index
  centerX: number; // tile centre as a fraction of the canvas, 0 left to 1 right
  centerY: number; // 0 top to 1 bottom
}

const CANONICAL_NAMES: readonly PlanCameraName[] = listPlanCameras({ sheets: [], aux: null });

// custom-cameras R21: a camera is named by its plan; `part` is the label for the person, the prompt name for the model.
const nameCamera = (names: readonly PlanCameraName[], part: keyof PlanCameraName) => (camera: number) => names[camera]?.[part] ?? `camera ${camera}`;
const sortByCamera = (cameras: number[]) => [...cameras].sort((a, b) => a - b);

// The caption of a sheet in the Debug tab: its camera labels in camera order.
export function describeSheetCaption(cameras: number[], kind: 'core' | 'aux' = 'core', names: readonly PlanCameraName[] = CANONICAL_NAMES): string {
  return kind === 'aux' ? 'Auxiliary' : sortByCamera(cameras).map(nameCamera(names, 'label')).join(', ');
}

// Where a tile centre lies on the canvas, in thirds: "left", "top-right", "centre".
export function describeTilePlace(centerX: number, centerY: number): string {
  const horizontal = centerX < 1 / 3 ? 'left' : centerX > 2 / 3 ? 'right' : '';
  const vertical = centerY < 1 / 3 ? 'top' : centerY > 2 / 3 ? 'bottom' : '';
  return [vertical, horizontal].filter((part) => part !== '').join('-') || 'centre';
}

function joinNames(names: string[]): string {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

function describeTiles(tiles: TilePlacement[], nameOf: (camera: number) => string): string {
  if (tiles.length === 0) return '';
  if (tiles.length === 1) return `The image holds one tile: the ${nameOf(tiles[0]!.camera)} view.`;
  const each = tiles.map((tile) => `${describeTilePlace(tile.centerX, tile.centerY)} tile: the ${nameOf(tile.camera)} view`);
  return `The image holds ${tiles.length} tiles (${each.join('; ')}).`;
}

function describeLeadReference(leadCameras: number[], nameOf: (camera: number) => string): string {
  const names = sortByCamera(leadCameras).map(nameOf);
  const views = names.length === 1 ? `the ${names[0]} view` : `the ${joinNames(names)} views`;
  return `Image 2 is the already textured image of the same object; it shows ${views}. Use it as the guide for the colours, materials and style of the views in image 1. Do not texture it, and do not paste its layout into the result.`;
}

interface SheetImagePromptParts {
  recipe: MapRecipe;
  description: string; // the enhancer's description, the same for every sheet
  referenceCount: number; // the user's references on the lead sheet; ignored when `leadCameras` is set
  leadCameras: number[] | null; // set on a follow-up sheet: the cameras the lead image shows
  aux: boolean;
  tiles: TilePlacement[];
  viewsMarked?: boolean; // false when no view carries marks (bas-relief R10, custom-cameras R23); marked when left out
  names?: readonly PlanCameraName[]; // the plan's cameras (custom-cameras R21); the canonical six when left out
}

// R14: opening, view marks note (marked core sheets only, snapshot-orientation R7), references note (the user's, or the lead image's),
// tile note, recipe text before, description, recipe text after, closing; each trimmed, empty ones left out.
export function buildSheetImagePrompt({ recipe, description, referenceCount, leadCameras, aux, tiles, viewsMarked = true, names = CANONICAL_NAMES }: SheetImagePromptParts): string {
  const nameOf = nameCamera(names, 'promptName');
  const referenceNote = leadCameras ? describeLeadReference(leadCameras, nameOf) : describeReferences(referenceCount);
  const tileNote = aux ? 'The tiles in the image are extra viewpoints of the same object.' : describeTiles(tiles, nameOf);
  return [IMAGE_OPENING, aux || !viewsMarked ? '' : describeViewMarks(), referenceNote,tileNote, recipe.textBefore, description, recipe.textAfter, IMAGE_CLOSING]
    .map((part) => part.trim())
    .filter((part) => part !== '')
    .join('\n\n');
}

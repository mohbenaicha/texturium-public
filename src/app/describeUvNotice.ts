const HIDDEN_PARTS = 'Hidden parts will be shown.';
const MASKS_REMOVED = 'This also removes the current material masks.';
const NORMAL_RECIPES_REMOVED = 'This also removes the editing settings of the normal maps. Generate the normal maps again for the new layout.';

const HEIGHTS_REMOVED = 'Normal maps that can be sharpened will no longer be sharpenable.';

interface UvNoticeScene {
  hasHiddenParts: boolean;
  hasMasksRecord: boolean;
  hasNormalRecipes: boolean;
  hasHeightRecipes: boolean; // normal-height-edit R13: a recipe whose base is a kept height, which the unwrap deletes
}

/**
 * The note in the Generate UV dialog: mesh edit R32 (hidden parts come back), mask-mode R26 (a re-unwrap removes the masks record) and normal-reauthor R18 (it removes the normal maps' recipes);
 * null when there is nothing to say.
 */
export function describeUvNotice({ hasHiddenParts, hasMasksRecord, hasNormalRecipes, hasHeightRecipes }: UvNoticeScene): string | null {
  const notes = [
    ...(hasHiddenParts ? [HIDDEN_PARTS] : []),
    ...(hasMasksRecord ? [MASKS_REMOVED] : []),
    ...(hasNormalRecipes ? [NORMAL_RECIPES_REMOVED] : []),
    ...(hasNormalRecipes && hasHeightRecipes ? [HEIGHTS_REMOVED] : []),
  ];
  return notes.length === 0 ? null : notes.join(' ');
}

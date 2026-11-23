const HIDDEN_PARTS = 'Hidden parts will be shown.';
const MASKS_REMOVED = 'This also removes the current material masks.';

/** The note in the Generate UV dialog: mesh edit R32 (hidden parts come back) and mask-mode R26 (a re-unwrap removes the masks record); null when there is nothing to say. */
export function describeUvNotice({ hasHiddenParts, hasMasksRecord }: { hasHiddenParts: boolean; hasMasksRecord: boolean }): string | null {
  const notes = [...(hasHiddenParts ? [HIDDEN_PARTS] : []), ...(hasMasksRecord ? [MASKS_REMOVED] : [])];
  return notes.length === 0 ? null : notes.join(' ');
}

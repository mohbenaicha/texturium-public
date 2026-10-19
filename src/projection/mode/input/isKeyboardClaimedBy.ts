const NON_TEXT_INPUTS: ReadonlySet<string> = new Set(['button', 'checkbox', 'radio', 'range', 'color', 'submit', 'reset', 'image', 'file']);

// Text entry, a select or a dialog has focus: the keys belong to it (a slider or a button does not take letters, so they still work there).
export function isKeyboardClaimedBy(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest('textarea, select, dialog, [role="dialog"], [role="alertdialog"], [contenteditable=""], [contenteditable="true"]') !== null) return true;
  if ((target as HTMLElement).isContentEditable === true) return true;
  return target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type);
}

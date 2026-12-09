/** The commands that change the document or its selection (the toolbar's and the keys'). */
export const DOCUMENT_COMMANDS = ['undo', 'redo', 'invert', 'fill', 'crop'] as const;

export type DocumentCommand = (typeof DOCUMENT_COMMANDS)[number];

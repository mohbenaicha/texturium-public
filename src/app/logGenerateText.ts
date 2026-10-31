// R35: writes one text of a Generate run to the browser console for debugging: a group titled with the label (bold orange), and one line per paragraph.
export function logGenerateText(label: string, text: string): void {
  console.group(`%c${label}`, 'color: #e58a1f; font-weight: bold');
  for (const paragraph of text.split(/\n\s*\n/)) {
    if (paragraph.trim() !== '') console.info(paragraph.trim());
  }
  console.groupEnd();
}
